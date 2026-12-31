# 核心功能 PRD：自然语言驱动的 3D 空间筛选与体块方案对比

- **产品名称**：Mini-City Copilot（AI 原生城市空间工作区原型）
- **研究街区**：上海徐汇漕河泾 / 虹梅路周边 1km × 1km（真实 OSM 现状建筑 + 路网 + 绿地 + 轨交 + 24 个教学控规地块）
- **领域词汇依据**：详见仓库根目录 [GLOSSARY.md](../GLOSSARY.md)

---

## 1. 目标用户与典型场景

- **城市更新规划师 / 建筑前期策划**：需要在 5 分钟内筛选片区可开发地块、评估轨交 500m/800m TOD 覆盖，并快速比选低密/高密两套体块指标是否触碰控高与容积率红线。
- **空间数据分析与汇报人员**：需要反复开关底图图层、高亮目标地块并一键输出结构化图文简报。

## 2. 核心交互流程

```text
用户输入自然语言
   │
   ▼
[FastAPI 意图路由器] ──(越界/篡改红线)──► REJECT_DOMAIN（红框拒答 + 解释红线不可变）
   │
   ▼ (合法意图)
返回有序 Tool Calls + 透明缺省声明 + Override Chips
   │
   ▼
[前端状态机] 自动压入 Map Snapshot 撤销栈
   │
   ▼
[Turf.js 确定性计算] → 更新 MapLibre 3D 画布 + 飞转聚焦 + 右侧 A/B 方案对比卡
```

## 3. 六大空间工具 Schema 规范

| 工具名 | 触发场景 | 核心参数 | 前端确定性动作 |
| :--- | :--- | :--- | :--- |
| `filter_parcels` | 按用地/面积/容积率筛选地块 | `land_use`, `min_area_sqm`, `min_max_far` | 过滤地块、黄色高亮描边、`fitBounds` 飞转聚焦 |
| `buffer_query` | 地铁/公园周边缓冲区查询 | `anchor_type`, `anchor_name`, `radius_m`(默认500), `land_use`, `min_area_sqm` | `turf.buffer` 绘制虚线缓冲圈 + `booleanIntersects` 相交筛选 |
| `toggle_layer` | 图层显隐或透明度调整 | `layer`, `visible`, `opacity` | 同步 MapLibre 图层 `visibility` / `fill-opacity` 及左侧勾选框 |
| `generate_massing` | 生成 3D 体块 A/B 对比方案 | `parcel_id`, `far_a`(默认1.5), `far_b`(默认2.8), `active_scheme` | 退线生成双塔 3D 体块，实时算 FAR/BCR/GFA/绿地率并判控规超限 |
| `undo_action` | 撤销上一步地图状态 | 无 | 弹出 `undoStack` 顶层快照并完整恢复画布与方案卡片 |
| `export_brief` | 导出分析与对比简报 | `format: "markdown"` | 生成含筛选表与 A/B 指标对比表的 Markdown 弹窗，支持复制/下载 |

## 4. 关键边界与异常处理规则

1. **红线保护规则（`REDLINE_IMMUTABLE`）**：任何要求“扩大地块红线”“调高控规限高”的指令必须硬拦截，不允许修改只读基底属性。
2. **透明缺省与一键改参（详见 `ADR-0002`）**：未给半径默认 500m、未给容积率默认 1.5 vs 2.8，气泡中以黄色提示条明示假设，并给出 1-click 切换胶囊。
3. **双轨容错（在线 LLM + 离线确定性引擎）**：配置 `.env` 时调用 OpenAI 兼容 Tool Calling；未配置 Key 或网络异常时自动无缝回退离线确定性引擎，保障演示零中断。
