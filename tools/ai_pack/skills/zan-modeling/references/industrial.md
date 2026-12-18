# 工业构件与材质

使用 `Zan.Modeling.Industrial`。长度为米，Y 向上。立面朝 +Z，墙体在 −Z。示例中的 `a` 是静态装配，`door` 可在开度改变时独立替换。

```zan
IndustrialAssembly a = new IndustrialAssembly();
IndustrialKit.Beam(a, -2.36f, 0, 0.28f, 4.4f);
IndustrialKit.Window(a, 4.8f, 1.2f, 0, 3.6f, 2.3f, 6, 4);
IndustrialKit.Panel(a, 0, 4.4f, 0.04f, 15.2f, 1.7f);
IndustrialKit.Rack(a, 0, 0, -5.2f, 5.4f, 3.7f, 1, 4);
IndustrialAssembly door = new IndustrialAssembly();
IndustrialKit.Shutter(door, 0, 0, 0.022f, 4, 3.6f, 0.78f);
```

各入口先传 `(a, x, y, z)`，x 为横向中心，y 为底部标高，z 为立面基准。用独立墙段围出门窗，检查洞口中心射线和实际通行高度。

| 后续参数 | 拼装约束 |
|---|---|
| `Beam(height)` | 柱和底板宽深 0.26，向后延伸 |
| `Window(width, height, columns, rows)` | 洞口含 0.035 高窗台。左右各外伸 0.045，深度 z−0.100 到 z+0.075。行列各 1–32，每格节距至少 0.13 |
| `Shutter(width, height, open)` | 导轨各外伸 0.078，卷箱各外伸 0.10、向上 0.36。深度 z−0.022 到 z+0.300。净空为高度乘以截到 [0,1] 的开度 |
| `Rack(width, height, depth, levels)` | z 为深度中心，首层板面在 y+0.20，多层时顶层在 y+height−0.10，层距至少 0.22 |
| `Panel(width, height)` | 波峰在 z，背面最深至 z−0.040 |

`a.Box(slot,cx,cy,cz,w,h,d,argb)` 按中心摆放。`a.Place(slot,mesh,x,y,z,argb)` 平移并按主轴投影。管线用 `a.Pipe(slot,path,radius,argb,segments)` 保留连续的周长和累计路径 UV。`Finish.Meters(slot)` 与 `Finish.MetersV(slot)` 给出一张贴图的横纵覆盖范围，砖墙为 1.45 × 1.30 米。不要在着色阶段二次缩放。

对 `a.Meshes()` 调用 `MeshInspector.Check`。上传时按 `a.MaterialAt(i)` 找材质，同一槽超过 65535 顶点会有多批。`MeshDocument` 只存几何和顶点色，需另存槽位才能还原材质。贴图由项目提供，按 `Finish.Name(slot)` 加 `_base.jpg`、`_normal.jpg`、`_orm.jpg` 组织。底色为 sRGB，法线为 OpenGL +Y，ORM 是线性 AO、粗糙度、金属度。三张图都应可解码且尺寸一致。积灰玻璃可用不透明方案，透明需求另做透射和排序。

使用 `Zan.Game.Gui` 的 `PbrMaterial`，填入 `Albedo`、`Normal`、`Orm`，保留 ORM 数据时将 `Metallic` 和 `Roughness` 乘数设为 1。构建时 `MeshUpload` 一次。阴影阶段 `ShadowDraw`，主绘制在 `BeginFrame3D` 与 `EndFrame3D` 之间依次绑定材质、用相同网格和底色键 `DrawMesh3DEx`，结束后 `PbrMaterial.Unbind`。深度仍保留时做 `ScreenLighting3D`，销毁前 `MeshDelete`。固定机位分别检查开关门、关闭投影和关闭环境遮蔽，再从近景检查掉漆、管线支架和接地。CPU 四视图只验证几何。
