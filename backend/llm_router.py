"""
Dual-track Spatial Intent Router (OpenAI-compatible API + Zero-Key Offline Deterministic Fallback).
Implements ADR-0002 (Smart Defaults with Inline Override + Strict Out-of-Domain Rejection).
"""

import json
import os
import re
from typing import Any

from backend.tools_schema import (
    ChatResponse,
    OverrideChip,
    SPATIAL_TOOLS_OPENAI_SCHEMA,
    ToolCall,
)

LAND_USE_ALIASES: list[tuple[str, str]] = [
    ("商住混合", "商住混合"),
    ("商住", "商住混合"),
    ("综合用地", "商住混合"),
    ("科研办公", "科研办公"),
    ("科创", "科研办公"),
    ("研发", "科研办公"),
    ("办公", "科研办公"),
    ("公园绿地", "公园绿地"),
    ("公园", "公园绿地"),
    ("绿地", "公园绿地"),
    ("商业", "商业"),
    ("住宅", "住宅"),
    ("居住", "住宅"),
]

LAYER_ALIASES: list[tuple[str, str, str]] = [
    ("现状建筑", "existing_building", "现状建筑"),
    ("已有建筑", "existing_building", "现状建筑"),
    ("建筑", "existing_building", "现状建筑"),
    ("规划地块", "parcel", "规划地块"),
    ("地块", "parcel", "规划地块"),
    ("红线", "parcel", "规划地块"),
    ("路网", "road", "路网"),
    ("道路", "road", "路网"),
    ("公园绿地", "green_space", "公园绿地"),
    ("绿地", "green_space", "公园绿地"),
    ("轨交", "transit_node", "轨交站点"),
    ("地铁", "transit_node", "轨交站点"),
    ("体块", "massing_proposal", "生成体块方案"),
    ("方案", "massing_proposal", "生成体块方案"),
]

REDLINE_MUTATION_PATTERNS = [
    r"(修改|扩大|缩小|挪动|删除|调整).{0,18}(红线|地块边界|规划面积|控高上限|法定)",
    r"(把|将).{0,18}(红线|地块面积|用地边界|控高).{0,8}(改大|扩大|翻倍|删掉|调高)",
]

NON_SPATIAL_PATTERNS = [
    r"天气|气温|下雨|股票|股价|彩票|笑话|写首诗|翻译这段|菜谱|做饭|星座|电影推荐",
]

DEFAULT_BUFFER_RADIUS_M = 500
DEFAULT_FAR_A = 1.5
DEFAULT_FAR_B = 2.8


def _extract_land_use(text: str) -> str | None:
    cleaned = re.sub(r"(?:公园|绿地)(?:周边|附近|缓冲|[\d\s\.]+(?:米|公里|km|m))", "", text, flags=re.I)
    for kw, canonical in LAND_USE_ALIASES:
        if kw in cleaned:
            return canonical
    return None


def _extract_min_area(text: str) -> float | None:
    m = re.search(r"(?:大于|超过|高于|以上|>=|>|面积[^\d]{0,4})\s*(\d+(?:\.\d+)?)\s*(?:万)?\s*(?:㎡|m2|平方米|平米)", text, re.I)
    if not m:
        m = re.search(r"(\d+(?:\.\d+)?)\s*(?:万)?\s*(?:㎡|m2|平方米|平米)\s*(?:以上|及以上)", text, re.I)
    if m:
        val = float(m.group(1))
        if "万" in m.group(0):
            val *= 10000.0
        return val
    return None


def _extract_min_far(text: str) -> float | None:
    m = re.search(r"(?:容积率|FAR)\s*(?:上限)?\s*(?:大于|超过|高于|>=|>|不低于)?\s*(\d+(?:\.\d+)?)", text, re.I)
    if m and ("筛选" in text or "找" in text or "查" in text or "列出" in text or "以上" in text):
        return float(m.group(1))
    return None


def _extract_radius_m(text: str) -> tuple[float, bool]:
    """Return (radius_m, is_defaulted)."""
    m_km = re.search(r"(\d+(?:\.\d+)?)\s*(?:公里|km|千米)", text, re.I)
    if m_km:
        return float(m_km.group(1)) * 1000.0, False
    m_m = re.search(r"(\d+(?:\.\d+)?)\s*(?:米|m\b)", text, re.I)
    if m_m:
        return float(m_m.group(1)), False
    return float(DEFAULT_BUFFER_RADIUS_M), True


def _extract_parcel_id(text: str, selected_parcel_id: str | None) -> str | None:
    m = re.search(r"(CHJ-\d{2})", text, re.I)
    if m:
        return m.group(1).upper()
    return selected_parcel_id


def _extract_far_pair(text: str) -> tuple[float, float, bool]:
    """Return (far_a, far_b, is_defaulted)."""
    # Look for explicit two FAR numbers like "1.5 和 2.8" or "2.0/3.6"
    nums = re.findall(r"(?:容积率|FAR|低密|高密|按|为|和|与|对比|/|vs)\s*(\d+(?:\.\d+)?)", text, re.I)
    valid = [float(n) for n in nums if 0.2 <= float(n) <= 8.0]
    # Deduplicate preserving order
    uniq: list[float] = []
    for v in valid:
        if v not in uniq:
            uniq.append(v)
    if len(uniq) >= 2:
        return uniq[0], uniq[1], False
    if len(uniq) == 1:
        v = uniq[0]
        other = round(max(1.0, v - 1.0), 1) if v >= 2.2 else round(v + 1.2, 1)
        return min(v, other), max(v, other), False
    return DEFAULT_FAR_A, DEFAULT_FAR_B, True


def route_offline(message: str, selected_parcel_id: str | None = None) -> ChatResponse:
    text = message.strip()

    # 1. Domain & Redline Rejection Gate
    for pat in REDLINE_MUTATION_PATTERNS:
        if re.search(pat, text):
            return ChatResponse(
                status="REJECT_DOMAIN",
                engine="offline_deterministic",
                reply="无法执行该操作：地块红线边界、法定面积及规划控高属于只读基底数据，系统仅支持在红线内生成可对比、可撤销的虚拟体块方案，不允许篡改法定地块红线。",
                rejected_reason="REDLINE_IMMUTABLE",
            )

    for pat in NON_SPATIAL_PATTERNS:
        if re.search(pat, text):
            return ChatResponse(
                status="REJECT_DOMAIN",
                engine="offline_deterministic",
                reply="我是「Mini-City Copilot」城市空间助手，仅支持上海徐汇漕河泾街区的地块筛选、轨交/绿地缓冲查询、图层控制、3D 体块方案对比、撤销及简报导出，不处理非空间闲聊请求。",
                rejected_reason="OUT_OF_SPATIAL_DOMAIN",
            )

    # 2. Undo
    if re.search(r"撤销|回退|恢复上一步|撤回|undo", text, re.I):
        return ChatResponse(
            status="EXECUTE",
            engine="offline_deterministic",
            reply="已撤销上一步地图操作，恢复至前一个空间状态快照。",
            tool_calls=[ToolCall(name="undo_action", arguments={})],
        )

    # 3. Export brief
    if re.search(r"导出|简报|报告|汇报|总结当前|export", text, re.I):
        return ChatResponse(
            status="EXECUTE",
            engine="offline_deterministic",
            reply="已为你整理当前研究区筛选结果与 3D 建筑体块方案对比简报，支持直接复制或下载 Markdown。",
            tool_calls=[ToolCall(name="export_brief", arguments={"format": "markdown"})],
        )

    # 4. Layer toggle (only when clearly asking to hide/show/opacity a layer, not searching parcels)
    if re.search(r"隐藏|关闭|关掉|显示|打开|开启|透明度", text) and not re.search(
        r"筛选|附近|缓冲|米内|方案|体块|容积率", text
    ):
        visible = not bool(re.search(r"隐藏|关闭|关掉", text))
        opacity_match = re.search(r"透明度[^\d]{0,4}(\d+(?:\.\d+)?)\s*(%)?", text)
        opacity = None
        if opacity_match:
            val = float(opacity_match.group(1))
            opacity = round(val / 100.0 if (opacity_match.group(2) or val > 1) else val, 2)
            visible = True
        for kw, layer_id, label in LAYER_ALIASES:
            if kw in text:
                args: dict[str, Any] = {"layer": layer_id, "visible": visible}
                if opacity is not None:
                    args["opacity"] = max(0.1, min(1.0, opacity))
                action_str = f"调整「{label}」图层透明度至 {int(args['opacity']*100)}%" if opacity is not None else (
                    f"已开启「{label}」图层" if visible else f"已隐藏「{label}」图层"
                )
                return ChatResponse(
                    status="EXECUTE",
                    engine="offline_deterministic",
                    reply=action_str + "。",
                    tool_calls=[ToolCall(name="toggle_layer", arguments=args)],
                )

    # 5. Compound or Single-step: Buffer Query / Filter / Massing Generation
    tool_calls: list[ToolCall] = []
    assumptions: list[str] = []
    override_chips: list[OverrideChip] = []
    reply_parts: list[str] = []

    has_buffer = bool(re.search(r"地铁|轨交|车站|站点|绿地周边|公园周边|公园附近|附近|周边|米内|公里内|缓冲", text))
    has_massing = bool(re.search(r"方案|体块|建筑生成|低密|高密|对比方案|生成建筑|开发强度", text))
    has_filter = bool(re.search(r"筛选|查找|找出|高亮|列出|哪些地块|大于|超过|以上|商业地|住宅地|科研|商住", text))

    land_use = _extract_land_use(text)
    min_area = _extract_min_area(text)
    min_far = _extract_min_far(text)

    if has_buffer:
        anchor_type = "green_space" if ("公园" in text or "绿地" in text) and "地铁" not in text and "轨交" not in text else "transit_node"
        radius_m, is_defaulted = _extract_radius_m(text)
        anchor_name = None
        for st in ("漕河泾开发区", "虹梅路", "桂林公园", "合川路"):
            if st in text:
                anchor_name = st
                break
        args = {"anchor_type": anchor_type, "radius_m": radius_m}
        if anchor_name:
            args["anchor_name"] = anchor_name
        if land_use:
            args["land_use"] = land_use
        if min_area is not None:
            args["min_area_sqm"] = min_area
        tool_calls.append(ToolCall(name="buffer_query", arguments=args))

        anchor_label = anchor_name or ("公园绿地" if anchor_type == "green_space" else "轨交站点")
        lu_desc = f"「{land_use}」" if land_use else ""
        area_desc = f"且面积 ≥ {int(min_area)}㎡ 的" if min_area else ""
        if is_defaulted:
            assumptions.append(f"未指定缓冲距离，已按 TOD 步行规范默认采用 {int(radius_m)}m 半径执行")
            for alt in (300, 800, 1000):
                override_chips.append(
                    OverrideChip(
                        label=f"改用 {alt}m",
                        prompt=f"筛选{anchor_label}{alt}米内的{lu_desc}{area_desc}地块",
                    )
                )
            reply_parts.append(
                f"已按默认 {int(radius_m)}m 缓冲半径检索「{anchor_label}」周边的{lu_desc}{area_desc}地块并在地图高亮（可直接点击下方胶囊切换半径）。"
            )
        else:
            reply_parts.append(
                f"已完成「{anchor_label}」{int(radius_m)}m 缓冲区空间筛选，高亮符合条件的{lu_desc}{area_desc}地块。"
            )
    elif has_filter and (land_use or min_area is not None or min_far is not None):
        args = {}
        if land_use:
            args["land_use"] = land_use
        if min_area is not None:
            args["min_area_sqm"] = min_area
        if min_far is not None:
            args["min_max_far"] = min_far
        tool_calls.append(ToolCall(name="filter_parcels", arguments=args))
        conds = []
        if land_use:
            conds.append(f"用地性质={land_use}")
        if min_area is not None:
            conds.append(f"面积≥{int(min_area)}㎡")
        if min_far is not None:
            conds.append(f"容积率上限≥{min_far}")
        reply_parts.append(f"已按条件（{'、'.join(conds)}）筛选并高亮匹配地块，地图已自动聚焦。")

    if has_massing:
        pid = _extract_parcel_id(text, selected_parcel_id)
        far_a, far_b, is_defaulted = _extract_far_pair(text)
        active = "A" if ("看方案A" in text or "切换低密" in text) else "B"
        args = {"far_a": far_a, "far_b": far_b, "active_scheme": active}
        if pid:
            args["parcel_id"] = pid
        tool_calls.append(ToolCall(name="generate_massing", arguments=args))
        target_desc = f"地块 {pid}" if pid else "当前选中的目标地块"
        if is_defaulted:
            assumptions.append(f"未指定具体容积率，已默认生成低密({far_a}) vs 高密({far_b})两套 3D 对比方案")
            override_chips.extend(
                [
                    OverrideChip(label="改用 1.2 / 2.2", prompt=f"给{pid or '当前地块'}生成容积率 1.2 和 2.2 的对比方案"),
                    OverrideChip(label="测试超限 2.0 / 4.2", prompt=f"给{pid or '当前地块'}生成容积率 2.0 和 4.2 的对比方案"),
                ]
            )
        reply_parts.append(
            f"已为{target_desc}生成 3D 建筑体块对比方案（方案 A 容积率 {far_a} vs 方案 B 容积率 {far_b}），并由 Turf.js 实时核算总建面、建筑密度与规划控高合规性。"
        )

    if tool_calls:
        return ChatResponse(
            status="EXECUTE",
            engine="offline_deterministic",
            reply=" ".join(reply_parts),
            tool_calls=tool_calls,
            assumptions=assumptions,
            override_chips=override_chips,
        )

    # Fallback helpful guidance (out of recognized spatial intent)
    return ChatResponse(
        status="REJECT_DOMAIN",
        engine="offline_deterministic",
        reply="未能识别明确的空间操作指令。你可以试试：「找地铁附近 500 米内的商业地块」「筛选面积大于 9000㎡ 的科研办公地块」「给 CHJ-02 生成低密和高密对比方案」或「隐藏现状建筑图层」。",
        rejected_reason="UNRECOGNIZED_INTENT",
    )


def route_with_llm_or_fallback(
    message: str,
    selected_parcel_id: str | None = None,
    active_mode: str = "auto",
) -> ChatResponse:
    """
    Use OpenAI-compatible Tool Calling if configured and active_mode == 'auto';
    otherwise transparently fall back to deterministic offline router.
    """
    api_key = os.getenv("OPENAI_API_KEY", "").strip()
    base_url = os.getenv("OPENAI_BASE_URL", "https://api.openai.com/v1").strip()
    model = os.getenv("OPENAI_MODEL", "gpt-4o-mini").strip()

    if active_mode == "offline" or not api_key:
        return route_offline(message, selected_parcel_id)

    try:
        import urllib.request

        sys_prompt = (
            "你是 Mini-City Copilot（上海徐汇漕河泾街区 AI 城市空间助手）。"
            "仅允许调用已注册的 6 个空间工具；严禁修改地块法定红线或回答非城市空间问题。"
            "若用户未给出缓冲半径，默认传 radius_m=500 并在回复中明确说明；"
            "若未给出容积率，默认传 far_a=1.5, far_b=2.8。"
            f"当前选中地块：{selected_parcel_id or '无'}。"
        )
        payload = {
            "model": model,
            "temperature": 0.1,
            "messages": [
                {"role": "system", "content": sys_prompt},
                {"role": "user", "content": message},
            ],
            "tools": SPATIAL_TOOLS_OPENAI_SCHEMA,
            "tool_choice": "auto",
        }
        req = urllib.request.Request(
            base_url.rstrip("/") + "/chat/completions",
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {api_key}",
            },
        )
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        msg = data["choices"][0]["message"]
        raw_calls = msg.get("tool_calls") or []
        parsed_calls: list[ToolCall] = []
        for tc in raw_calls:
            fn = tc.get("function", {})
            args = json.loads(fn.get("arguments") or "{}")
            parsed_calls.append(ToolCall(name=fn["name"], arguments=args))
        if parsed_calls:
            return ChatResponse(
                status="EXECUTE",
                engine="openai_compatible",
                reply=msg.get("content") or "已解析空间意图并下发地图工具执行。",
                tool_calls=parsed_calls,
            )
        return ChatResponse(
            status="REJECT_DOMAIN",
            engine="openai_compatible",
            reply=msg.get("content") or "该请求不在空间工具支持范围内。",
            rejected_reason="LLM_DECLINED",
        )
    except Exception:
        # Seamless fallback so demos never crash when API key/network fails
        return route_offline(message, selected_parcel_id)
