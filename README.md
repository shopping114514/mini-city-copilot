# Mini-City Copilot — AI 原生三维城市空间工作区原型

面向“自然语言 + GIS + 三维可视化 + 生成式方案对比”场景的端到端产品与工程原型，以 **上海徐汇漕河泾 / 虹梅路 1km × 1km** 真实 OpenStreetMap 街区为底图底座。

![Mini-City Copilot 3D Workspace Preview](docs/preview_3d_workspace.png)

> 完整实测记录与线上问题修复见 [CHANGELOG.md](CHANGELOG.md)（已内置本地化 MapLibre/Turf 静态资源并修复 Windows `.js` MIME 兼容，支持 100% 离线秒开）。

## 核心亮点

- **真实 OSM 街区 + 教学控规分层（`GLOSSARY.md`）**：严格分离「不可变规划地块红线（24 个）」「只读 OSM 现状建筑（189 栋 3D 拉伸）」「非破坏性 3D 生成体块方案（A/B 对比，可随时撤销）」。
- **AI 意图解析 + Turf.js 确定性空间引擎（`ADR-0001`）**：大模型只负责把自然语言解析为 6 个白名单工具调用；面积、地铁/公园缓冲区相交、容积率（FAR）、建筑密度（BCR）、总建面（GFA）与控高合规预警全部由前端 Turf.js 实时计算，杜绝数值幻觉。
- **透明缺省与一键改参（`ADR-0002`）**：说“找地铁附近的商业地”时无需多轮反问，立即按 TOD 500m 渲染高亮并在气泡下方给出 `[改用 300m] [改用 800m] [改用 1000m]` 一键切换胶囊；对篡改红线和非空间闲聊则严格拒答。
- **双轨运行 + 20 条自动化 Eval**：支持 `.env` 配置 OpenAI 兼容 API，同时内置零 Key 离线确定性引擎，拉下来直接可演示、可复现 20 条评测集。

## 项目结构

```text
mini-city-copilot/
├── GLOSSARY.md                     # 领域词汇表（Parcel / Existing Building / Massing Proposal）
├── docs/
│   ├── adr/                        # 3 份核心架构决策记录（ADR-0001 ~ 0003）
│   ├── 01_竞品分析_AI空间工具.md     # Felt / Forma / Giraffe / ArcGIS Online 对比
│   ├── 02_核心功能PRD_自然语言空间交互.md
│   └── 03_AI意图与工具调用评测集.md
├── scripts/fetch_osm_caohejing.py  # 可复现的 Overpass OSM 街区抓取与地块叠加脚本
├── data/caohejing_district.geojson # 冻结的徐汇漕河泾真实 OSM + 24 个控规地块快照
├── backend/                        # FastAPI 路由、6 工具 Schema、双轨意图解析器
├── frontend/                       # MapLibre GL JS 3D 画布 + Turf.js 空间引擎 + 方案对比台
├── evals/                          # 20 条场景评测集与自动化评测脚本
└── tests/                          # pytest 接口与评测回归测试
```

## 快速启动

```bash
pip install -r requirements.txt
# 1. 运行 20 条 AI 空间意图评测集 & 单元测试
python evals/run_eval.py offline
pytest -v

# 2. 启动三维空间工作区（浏览器打开 http://127.0.0.1:8000）
uvicorn backend.main:app --reload --port 8000
```

> 可选：复制 `.env.example` 为 `.env` 并填入 `OPENAI_API_KEY` / `OPENAI_BASE_URL` / `OPENAI_MODEL` 即可切换为真实大模型 Tool Calling；留空则自动运行离线确定性引擎。
