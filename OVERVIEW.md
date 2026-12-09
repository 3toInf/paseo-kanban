# 项目工作看板

在 Paseo 侧边栏打开「工作看板」，选择项目的 workspace，或从 workspace 的面板直接进入。一个项目共享一张板。桌面横向展示阶段，手机通过阶段切换浏览卡片。

在「阶段设置」选择执行主机、workspace 和 Agent。新会话按目标主机提供的 harness 与模型创建，已有会话显示当前模型和运行状态。打开工作项，可以覆盖某个阶段的指派，再移动卡片。人决定是否进入下一列。运行中选择「交接给此 Agent」会等待原任务结束；要提前交接，可以先在原会话停止任务，随后在卡片核实执行状态。

协调机需要 Paseo 0.19.1 或以上、支持内置 SQLite 的 Node.js（已验证 Node 24）与 Git。执行机需要 Paseo、Git、PATH 上的 Node 和相应 provider。先在协调 daemon 的 Connected Hosts 登记执行机，并在两端准备项目的 workspace。打开看板只列出协调主机能访问的目标。

交接版本可以填完整 SHA、已推送到 `origin` 的分支、或 GitHub 的 `PR #42`。协调端固定 SHA，派发前检查目标 workspace 的 HEAD 和工作区。版本不一致或有未提交改动会显示阻塞详情；准备好干净的目标 workspace 后，在卡片重试。Review 移入 Test 时留空版本即可沿用已审 SHA。在执行记录中可以查看版本、会话和结果摘要。

看板与执行历史保存在协调机的 `$PASEO_HOME/plugin-data/paseo-kanban/boards.sqlite`，默认主目录为 `~/.paseo`。工作项、阶段说明及上游结果会发送给被指派的 Agent。打开看板后，协调端在后台检查执行结果；重载插件后首次打开看板会恢复检查。遇到远端回执丢失，看板保留原会话供核实。
