# Changelog

## Desktop V1.3.0 Alpha — 2026-12-16

### 日本語

- 「塗装データ削減」タブを追加しました。物理解析をせずに、同じBody内で隠れた面の塗装と単色の立方体の色指定を整理したコピーを保存できます。
- ブロックの順序と、ボディ管理で手動で除外したBodyの塗装はそのまま残ります。保存後にXMLの容量と削減率を確認できます。
- 「フィジックス削減」と「塗装データ削減」を切り替えても、解析結果とプレビューの視点を保持します。

### English

- The new **Paint Cleanup** tab removes redundant paint from hidden faces within the same Body and combines uniform cube colors. You can save a copy without running physics analysis.
- Paint cleanup preserves block order and the paint on manually excluded Bodies. After saving, you can see the XML size and percentage saved.
- Switching between **Physics Optimization** and **Paint Cleanup** preserves your analysis and camera view.

## Web V1.2.0 Alpha — 2026-12-16

### 日本語

- 「フィジックス削減」と「塗装データ削減」を別々のタブから使えるようになりました。塗装だけを削減する場合は物理解析が不要で、ブロックの順序も変わりません。
- 同じBody内で完全に隠れていると判定できた面の塗装を省き、単色の立方体の色指定をまとめます。ボディ管理で手動で除外したBodyの塗装は保持します。
- 保存後にXMLの容量がどれだけ減ったかをバイト数と割合で確認できます。
- 拡張子が `.BIN` や `.BiN` のComponent MODファイルが読み込みや保存時に抜ける問題を修正しました。

### English

- **Physics optimization** and **Paint cleanup** now have separate tabs. Paint cleanup preserves block order and works without physics analysis.
- Paint cleanup removes redundant paint from faces confirmed to be fully hidden within the same Body and combines color settings on single-color cubes. Bodies you exclude in Body Management keep their original paint.
- After saving, you can see how much smaller the XML is in bytes and as a percentage.
- Fixed an issue that could cause Component MOD files with extensions such as `.BIN` or `.BiN` to be skipped when loading or saving.

## Web V1.1.0 Alpha — 2026-12-15

### 日本語

- 一部の大型ビークルでPhysics Flooderの解析中に `Maximum call stack size exceeded` が発生し、解析が止まる不具合を修正しました（[報告 #1](https://github.com/okamuru/stormworks-physics-shape-optimizer/issues/1)）。
- ファイル選択と解析設定をコンパクトにまとめ、予測削減数と削減率を追加しました。
- 現在と最適化後の表示をワンクリックで切り替えられます。対応ブラウザでは、3Dプレビューとボディ管理を全画面で使えます。

### English

- Fixed a `Maximum call stack size exceeded` error that interrupted Physics Flooder analysis on some large vehicles ([issue #1](https://github.com/okamuru/stormworks-physics-shape-optimizer/issues/1)).
- Made file selection and search settings more compact. Results now show the predicted reduction in shapes and the percentage saved.
- Switch between the current and optimized views in one click. On supported browsers, use fullscreen for both the 3D preview and Body Management.

## Desktop V1.2.2 Alpha — 2026-12-15

### 日本語

- Physics Flooderで大きな密閉区画を解析する際に、探索を終えた境界の情報を早く解放するようにしました。

### English

- Physics Flooder analysis now releases completed boundary data earlier when processing large sealed compartments.

## V1.2.1 Alpha — 2026-09-01

### 日本語

#### 修正

- 標準ドアで閉じられた空間をPhysics Flooderが開放空間として扱い、ゲーム内より多いPhysics Shape数を予測する問題を修正しました。

### English

#### Fixed

- Fixed Physics Flooder treating spaces sealed by built-in doors as open, which could predict more Physics Shapes than the game generates.

## V1.2.0 Alpha — 2026-09-01

### 日本語

#### 主な追加・改善

- XML編集ブロックのPhysics Shape解析・最適化に全面対応しました。整数行列による拡大・縮小、軸反転、せん断、軸を0にした変形を含む既知のPhysicsブロックを処理できます。
- XML編集されたウェッジなどについて、変形後のclip plane、ボクセル間隔、結合判定をStormworksの挙動に合わせました。
- Physics Flooderの水密Surface判定もXML整数変形に対応しました。
- XML編集ShapeもRustネイティブ評価の対象となり、大型のXML編集車両でも高速な探索経路を利用できます。
- 対応外Componentを順序境界として保持し、対応Componentがその境界を越えない範囲で最適化するよう改善しました。

#### 修正

- XML編集された非立方Shapeで、ゲーム内では生成されない退化したconvex shapeがShape数や3Dプレビューへ含まれる問題を修正しました。
- XML編集Shapeの結合時に、一部の隣接ボクセルが誤って分割される問題を修正しました。
- 3Dプレビューで車両の前後方向が逆に表示される問題を修正しました。

### English

#### Added and improved

- Added comprehensive Physics Shape analysis and optimization support for XML-edited blocks, including integer scaling, axis reflection, shearing, and transforms with a zeroed axis for known Physics blocks.
- Matched transformed clip planes, voxel spacing, and merge behavior for XML-edited non-cube blocks such as wedges to Stormworks.
- Added XML integer-transform support to Physics Flooder watertight Surface evaluation.
- Extended the Rust native evaluator to XML-edited Shapes so large edited vehicles can continue to use the accelerated search path.
- Unsupported Components now remain as ordering barriers, allowing supported Components to be optimized without crossing them.

#### Fixed

- Fixed degenerate convex Shapes from XML-edited non-cube blocks being counted or shown even though the game does not generate them.
- Fixed some adjacent XML-edited Shapes being split into separate groups incorrectly.
- Fixed the 3D preview showing the vehicle's fore-aft direction reversed.
