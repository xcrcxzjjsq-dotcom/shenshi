# 七项功能交付文档

- [开发文档](开发文档.md)：架构、协议、模块、接口、限制。
- [使用说明](使用说明.md)：七项功能的用户操作路径。
- [测试报告](测试报告.md)：单测、CI、真实界面验收、未覆盖项。
- [问题跟踪台账](问题跟踪台账.md)：已修复和未关闭问题。
- [上线注意事项](上线注意事项.md)：上线检查、灰度、监控、回滚。

安装包：`发布包/神识 Setup 1.10.0.exe`，135,200,221 字节，SHA256 `341C9EAEA2DEE0098B298551D9AD0198399C28E328F5AE802E4E52B2956D561E`。

验证证据目录：`验证记录/七项功能`。

常用命令：

```powershell
npm run typecheck
npm run test:unit
npm run build
powershell -NoProfile -ExecutionPolicy Bypass -File 脚本/ci.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File 脚本/运行监控.ps1 -数据根 '<数据根绝对路径>'
```
