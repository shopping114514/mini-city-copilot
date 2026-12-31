# 更新日志（Changelog）

本文件记录 **Mini-City Copilot** 的全部版本迭代、端到端实测结果与线上问题修复记录。

---

## [v1.2.0] - 2026-12-31

### 新增能力（对标 Autodesk Forma、Giraffe、Digital Blue Foam、Delve 与 Felt）
- **4 种参数化建筑类型学 + 实时调参滑块**（`frontend/js/spatial.js`、`app.js`）：将体块生成升级为 4 种真实城市设计形态——**裙房双塔（`podium_tower`）**、**围合庭院（`courtyard`）**、**行列板楼（`slab_rows`）**、**周边街区（`perimeter_block`）**；右侧面板支持直接切换形态并拖动目标容积率滑块，3D 建筑体块与所有指标毫秒级实时联动。
- **上海 31.17°N 太阳方位角与 3D 地面阴影实时模拟**：新增 `simulate_sunlight` 工具与地图顶部日照控制条（支持冬至 / 春分 / 夏至，`08:00–17:00` 拖动），同步旋转 MapLibre 3D 光照并实时投影建筑地面阴影多边形。
- **开发经济可行性测算与四维空间综合评分**（`spatial_score`）：自动核算可租售净面积（NLA）、配建车位数、预估建安成本与开发货值（亿元），并展示「控规合规 / 日照采光 / TOD 可达性 / 经济收益」0–100 四维评分条。
- **浮动专业 GIS 工具条与用地结构占比条**：支持地图两点 Turf.js 真实测距（附步行分钟换算）、3D/2D 俯视一键切换，以及随筛选实时联动的片区用地面积比例条。
- **工具白名单与评测集扩充（6 → 8 工具，20 → 26 用例）**：新增 `simulate_sunlight`、`spatial_score` 及 6 条新评测用例（`E21`–`E26`）。

### 修复（26 条评测回归中发现）
- **类型学 A/B 顺序错位（`E21`）**：修复 `_extract_typologies` 按字典顺序匹配的问题，改为按用户输入文本中的先后出现位置排序。
- **缓冲关键词误触发（`E22`）**：提取缓冲意图前先剔除“周边街区 / 周边式”，防止周边街区体块指令误触发 `buffer_query`。

### 验证结果
- `python evals/run_eval.py offline`：**26/26（100.0%）** 全部通过（平均延迟 0.39 ms）。
- `pytest -v`：**4/4** 全部通过。
- Playwright + Chrome（1440×900）实测点击「CHJ-02 围合庭院 vs 裙房双塔」与「冬至 15:00 日照阴影」：**0 报错**，已更新预览图 `docs/preview_3d_workspace.png`。

---

## [v1.1.0] - 2026-12-31

### 界面重构（按个人 17 库四步法 UI 工作流）
- **纯净建筑工作室浅色默认 + 一键深色切换**：去掉通用暗色霓虹发光风格，采用高对比度纯净浅色工作室主题（`#fafafa` / `#ffffff` / `#18181b`），切换深浅模式时 MapLibre 三维底图配色同步联动。
- **统一 Lucide 风格内联 SVG 图标**：清除全部 Emoji 图标，统一替换为 1.65px 描边 SVG 图标。
- **Emil Design Eng 动效与 Sonner 轻提示**：去掉 `transition: all`，统一显式属性过渡（`cubic-bezier(0.23, 1, 0.32, 1)`、`140ms/220ms`）、按钮微压反馈、`prefers-reduced-motion` 及撤销/复制/导出/切主题轻提示。
- **扁平方案对比台账与首帧出图优化**：将 A/B 对比重构为等宽数字（`tabular-nums`）扁平对比表，并将 8 组 GeoJSON 数据源与 11 个图层前置写入初始 `style` 对象，首帧即刻渲染 3D 建筑。

---

## [v1.0.0] - 2026-12-31

### 初始版本发布
- **真实上海徐汇漕河泾 OSM 街区快照**：包含 189 栋真实 3D 现状建筑、63 条路网、4 块绿地、5 个轨交站点及 24 个教学控规地块（`data/caohejing_district.geojson`）。
- **双轨 AI 意图路由 + 前端 Turf.js 确定性计算**：支持 `.env` 接入 OpenAI 兼容 API 与零 Key 离线确定性回退、透明缺省 500m 缓冲 + 一键改参胶囊、法定红线修改硬拦截（`REDLINE_IMMUTABLE`）。
- **完整产品与架构文档**：沉淀 `GLOSSARY.md`、3 份 ADR（`docs/adr/0001`–`0003`）、竞品分析、核心 PRD 与评测集复盘文档。

### 修复（首次端到端实测中发现）
- **消除外部 CDN 阻塞**：实测发现国内访问 `unpkg.com` 超时会阻塞地图初始化，已将 `maplibre-gl.js`、`maplibre-gl.css`、`turf.min.js` 全部本地化打包进 `frontend/vendor/`，实现 100% 离线秒开。
- **修复 Windows ES Module MIME 拒载**：Windows 注册表可能将 `.js` 映射为 `text/plain` 导致浏览器拒载模块脚本，已在 `backend/main.py` 显式注册 `.js -> application/javascript` 与 `.css -> text/css`。
- **修复 3 项初版评测边界问题（17/20 → 20/20）**：补齐“1万平方米 以上”空格匹配（`E04`）、剥离公园缓冲锚点词防用地误判（`E10`）、放宽控高红线拦截字符窗（`E18`）。
