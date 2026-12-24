# 「千岁樱学园」UI — 蒙德里安 × 极简扁平版（当前项目同步导出）

本目录依据当前项目源码（`app/client/src/style.css`、`portal/portal.css`、`bbs/bbs.css`、`phone/phone.css` 及各视图 TS）与 `细调修改/ui改进意见.md` 同步重绘，由 `node app/tools/export_figma_ui_mondrian_flat.mjs` 生成。

## 当前项目 UI 落实说明
1. **黑白灰主色 + 宝蓝/明黄/朱红强调**：纯白 `#FFFFFF`、浅灰 `#F4F4F4`、纯黑 `#111111`，强调色 `#1D4ED8` / `#FACC15` / `#D93829`，无圆角、无阴影、无毛玻璃。
2. **方正品尚黑 + 手写体 FZFengYKSJ**：与 `app/client/public/assets/fonts/` 及 `style.css` 一致，常规界面引入 `方正品尚黑简体` 4 个字重（Regular/Medium/DemiBold/Bold），手写区域引入 `FZFengYKSJ`。
3. **零 Emoji · iOS 7 & Windows 8 Metro 扁平图标**：所有图标均以几何磁贴与细线图标重绘。
4. **真实校徽/校名素材**：登录页、门户顶栏、个人档案均内嵌 `素材/校徽校名` 的正式 PNG。
5. **当前架构逐屏同步**：
   - 登录页：8 列 × 7 行 6px 间隙蒙德里安网格 + 居中白色登录单元格；
   - HUD：ESC/TAB 按钮、黄边黑底 JST 时钟、152×152 小地图、展开式表情轮盘、聊天栏与交互胶囊；
   - 手机：彩色 Metro 应用磁贴主屏、含画质/FPS/FOV 的设置页、iOS 深色全屏相机；
   - 装修编辑器：放置/删除/旋转/清空/保存/退出工具栏 + 10 类家具资产栏；
   - 互动弹窗：留言本双页编辑器、15×15 五子棋、女川町观测终端 7 日预报；
   - 黑板/放送室/乐器：黑板涂鸦编辑、R2 广播曲库、15 白键立式钢琴控制台；
   - 门户：58px 顶栏、表格型 BBS、340px 通讯录主从私聊、档案表格 + 实际立绘、客户端下载卡片。
