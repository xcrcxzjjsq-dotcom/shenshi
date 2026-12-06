---
name: Vue3前端
description: 在工作区创建或修改 Vue 3 + Element Plus + Vite 前端项目，写完必须安装依赖并通过构建。
tags: Vue3,ElementPlus,前端,脚手架
updatedAt: 1763683200000
---

# Vue3 前端

## 适用场景
用户要求新建 Vue 3 页面、组件、管理后台，或修改工作区里已有的 Vue 3 + Element Plus 项目。

## 前置检查
1. list_directory 查看工作区，确认是新建项目还是已有项目。
2. 已有项目先 read_file 读 package.json、vite.config.ts、src/main.ts，按现有版本和目录结构改，不要擅自升级大版本。
3. 新建项目默认组合：Vue 3.5.x、Vite 6.x、TypeScript 5.7.x、Element Plus 2.9.x、@vitejs/plugin-vue 5.x、vue-tsc 2.x。

## 执行步骤
1. 新建项目时先写最小可运行骨架：
   - package.json：scripts 包含 dev、build、preview；依赖写明确版本号，不用 latest。
   - index.html、vite.config.ts、tsconfig.json、tsconfig.node.json。
   - src/main.ts 注册 Element Plus 与样式，src/App.vue 提供首屏。
   - src/components 下按功能拆分组件，不要把所有逻辑堆在 App.vue。
2. 修改已有项目时先定位入口、路由、状态管理和样式文件，只改与需求相关的文件。
3. 表单、表格、弹窗优先用 Element Plus 的 ElForm、ElTable、ElDialog，并处理 loading、空状态、错误提示。
4. 写完执行 npm install，再执行 npm run build；构建失败就根据报错修到通过。
5. 需要可视化验收时启动 dev 服务并截图，但不要把临时截图当成最终交付。

## 验收标准
- npm run build 退出码为 0。
- 页面在 1280×800 和窄屏下都不横向溢出。
- 交互有禁用态、加载态和失败提示，不是只有成功路径。
- 不把密钥、令牌写进前端代码或提交到仓库。

## 常见坑
- 依赖不写版本号，导致下次安装拿到不兼容的大版本。
- 只改页面不跑构建，模板里的类型错误留到用户机器上才暴露。
- 在 Vue 模板里直接写复杂业务逻辑，导致组件无法复用和测试。
