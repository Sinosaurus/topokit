# Changesets

所有可发布的 `@nova-cbb/topo-*` 包采用 **fixed** 统一版本号。

- 记录变更：`pnpm changeset`（选择包与 semver 级别，填写说明）
- 生成版本与 CHANGELOG：`pnpm version-packages`
- 发布（先跑完整 ci:gate）：`pnpm release`
