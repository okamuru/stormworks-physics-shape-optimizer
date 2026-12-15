# SPSO Web V1.2.0 Alpha

Stormworks Physics Shape Optimizer — browser-local preview by IrisNuiYaMa_164.
[Web版を開く / Open SPSO Web](https://okamuru.github.io/stormworks-physics-shape-optimizer/) · [更新履歴 / Changelog](https://github.com/okamuru/stormworks-physics-shape-optimizer/blob/main/CHANGELOG.md)

## 使い方

1. 車両XMLをドロップ、または選択します。
2. 自分のStormworksから `rom/data/definitions` フォルダを選択します。ZIPも使えます。
   macOSでは `stormworks.app/Contents/Resources/rom/data/definitions` にあります。
   アプリ内フォルダを選べない場合はコピーまたはZIP化して選んでください。
3. 「フィジックス削減」タブで「解析を開始」を押します。「停止」で中断できます。
4. 現在／最適化後をプレビューし、「最適化コピーを保存」でダウンロードします。
   元のXMLは上書きしません。保存時に探索をやり直しません。

塗装だけを整理するには、手順2のあとに「塗装データ削減」タブを開き、「塗装だけ削減して保存」を押します。
物理解析は不要です。元のブロック順を保ち、別のコピーをダウンロードします。
ボディ管理で最適化から外したBodyの塗装はそのまま残ります。
あとでブロックを外すと隠れていた面の色が変わる場合があります。

Component MOD付き車両は、XMLと同名のフォルダにあるBINファイルも選択します。
保存時はXMLとBINフォルダをまとめたZIPになります。

ボディ管理はアプリ版と同じ「Bodyレイヤー」パネルを使います。
クリックで単独選択し、同じBodyを再クリックすると解除します。
Ctrl/⌘＋クリックで追加・解除、一覧のShift＋クリックで範囲選択できます。
3D内のShift＋クリックは追加選択、Alt＋クリックは重なったBodyの切り替えです。
目のボタンは表示、チェックボックスは最適化対象を切り替えます。
選択中のBodyのスイッチを押すと選択全体へ適用します。
絞り込み、各項目での昇順・降順、共通のゴースト不透明度、未選択時の全体不透明度を設定できます。
選択を含むUndo/Redo、表示・除外の初期化、複数選択時の一括操作に対応します。
一覧と3DでBodyの色を揃え、マウスを重ねると対応するBodyを強調します。
カメラの向きは表示切替で保持し、フォーカスでは方向を維持して対象へ近づきます。
操作一覧は画面下の「操作のヒント」にあります。

ファイルの内容はサーバーに送信しません。Definitionsの記憶は任意です。
記憶のチェックを外すとこのツールのDefinitionsキャッシュを削除します。
ゲーム更新後はDefinitionsを選び直してください。

Web試作版はCPUワーカー1つ、車両XMLは128 MiBまでです。
ブラウザや空きメモリにより、上限より小さい車両でも処理できない場合があります。
巨大な車両にはデスクトップ版を推奨します。原本をバックアップし、結果はゲーム内でも確認してください。

## Quick start

For paint cleanup alone, select the XML and Definitions, open the **Paint cleanup** tab, and choose **Save paint-only copy**. This preserves block order and skips physics analysis. Bodies excluded in Body Management keep their original paint. Removing parts later may reveal a different color underneath.

Choose a vehicle XML and the `rom/data/definitions` folder from your own Stormworks installation (a ZIP also works). Start analysis, compare Current/Optimized, and save a new optimized copy. Processing is local and saving does not repeat the search. Add the matching component BIN files when needed; such vehicles download as a ZIP package.

Body Management uses the desktop-style Body Layers panel. Click to select one Body (click again to clear), Ctrl/⌘-click to add/remove, and Shift-click for a range in the list. In 3D, Shift-click adds to the selection and Alt-click cycles through overlapping Bodies. Filter and sort the list, toggle visibility or optimization for a selected group, and adjust shared opacity. Undo/redo includes selection changes. Hover highlights the corresponding Body in both views. All shortcuts are listed below the preview. Japanese/English can be switched in the header; detailed engine messages may remain Japanese.

This preview uses one analysis worker. XML files are limited to 128 MiB; practical limits depend on browser memory. Keep backups and verify results in-game. Use the desktop release for larger vehicles.

## Run from source

Requires Node.js 22.13+ and Python 3. The Rust runtime is included as a reproducible build artifact; its corresponding source is in `engine-source/native_core`.

```sh
npm ci
npm run build
npm start
```

Open http://127.0.0.1:5173. For development use `npm run dev`.
The build generates a static `dist/client` folder, suitable for static hosting without a paid analysis server.

To rebuild the Rust artifact, install the Rust `wasm32-unknown-unknown` target, then run:

```sh
cargo build --manifest-path engine-source/native_core/Cargo.toml --release --locked --target wasm32-unknown-unknown --config 'profile.release.panic="abort"'
```

Copy `engine-source/native_core/target/wasm32-unknown-unknown/release/swphysics_native.wasm` to `public/runtime/swphysics_native.wasm`, then build the site again. If all shared sources are present in the parent repository, the build refreshes the core from those files. Set `SPSO_USE_CACHED_ENGINE=1` to use the bundled Web sources and WebAssembly module, as GitHub Pages does.

## License and privacy

Application: GPL-3.0, see `engine-source/LICENSE`. `/source.zip` contains corresponding application source. Third-party notices are in `public/licenses` and `THIRD_PARTY_NOTICES.md`. No Stormworks installation files or personal vehicles are included.
