# Zan 服务端 ZanSql 现代规范指南

Zan 现已完全对齐 C# ZanSql 的现代 ORM 架构与最佳实践，彻底淘汰早期的弱类型字符串拼表模型（如 `Model.Define` / `ModelRow`）和短生命周期裸连接管理。

---

## 一、核心设计哲学与规范

1. **统一长生命周期门面 `IZanSql`**
   - 框架层（如 `AppServices`）由连接池统一构建并持有单例 `IZanSql`；
   - 控制器与服务层统一通过 `Orm()` / `AppServices.Current().Orm()` 获取门面；
   - 杜绝在业务代码中频繁传递、开启裸连接 `IDbConnection`。

2. **强类型通用泛型仓储 `BaseRepository<T>`**
   - 控制器中对仅需标准 CRUD 的表，直接使用 `this.Repo<T>()`，禁止定义空壳 `*Dao` / `*Repo` 子类；
   - 开箱即用标准 CRUD：`ById` / `All` / `Insert` / `InsertIdentityAsync` / `InsertBatch` / `Update` / `Delete` / `SelectAll` / `Count`；
   - 仅当表存在特定领域查询或聚合逻辑时才创建自定义 DAO（继承 `BaseRepository<T>`），不要重复实现已由父类提供的 `ById` / `Delete` / `All` / `Update`。

3. **双构造器支持（仅自定义 DAO）**
   ```zan
   class SysUserDao : BaseRepository<SysUser> {
       public SysUserDao(IZanSql fsql) : base(fsql) {}
       public SysUserDao(IDbConnection db) : base(db) {}
   }
   ```
   同时兼容依赖注入现代 `IZanSql` 与连接级调用。

4. **CodeFirst 结构同步**
   - 使用 `fsql.CodeFirst().SyncStructure<T>()` 进行表结构幂等同步，替代旧版硬编码 DDL。

5. **事务与工作单元 `IUnitOfWork`**
   - 涉及多表事务操作时，统一通过 `fsql.CreateUnitOfWork()`：
   ```zan
   using (IUnitOfWork uow = fsql.CreateUnitOfWork()) {
       userRepo.Attach(uow);
       roleRepo.Attach(uow);
       // 事务操作...
       uow.Commit();
   }
   userRepo.Detach();
   roleRepo.Detach();
   ```

---

## 二、示范代码

完整强类型实战范式请参考：
- `tests/conformance/orm_zansql.zan`：全功能覆盖与回归测试。
