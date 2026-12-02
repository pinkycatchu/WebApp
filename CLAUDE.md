# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## このリポジトリについて

木質材料学研究室の暴露試験体を管理するための、ビルド不要（`package.json`なし）の静的サイト。各ページはCDN経由でTailwindを読み込み、共通の`header.js`を読み込むだけのプレーンなHTML群。ローカルのバックエンドは存在せず、データはすべてGoogleスプレッドシート＋Googleドライブに保存され、1つのGoogle Apps Script（GAS）ウェブアプリ経由でのみアクセスする。

## ローカルでの動作確認

インストールやビルドのコマンドは無い。プレビューするには：

```
python -m http.server 8000
```

を実行し、`http://localhost:8000/index.html`を開く。**`file://`で直接開かないこと** — GASへの`fetch()`呼び出しや、`form.html`のカメラ許可APIは`http(s)`オリジンを要求する。

`form.html`はページ読み込み時（デフォルトで「QRコード読み取り」が選択されている状態）に自動でカメラを起動する（CDN配信の`html5-qrcode`ライブラリ経由）。このページを開く/テストする際はブラウザ標準のカメラ許可ダイアログが出る点に注意。

このリポジトリにテストスイート・linter・CI設定は存在しない。

## アーキテクチャ

**ページ構成**: `index.html`（ダッシュボード/一覧）、`form.html`（測定・移動の入力）、`photo.html`（ギャラリー＋カメラ撮影）、`calendar.html`（FullCalendar表示）、`materials.html`（参考資料）、`howtouse.html`、`contact.html`。各ページは自己完結しており、マークアップとページ固有の`<script>`ロジックを持つ。`GAS_API_URL`は各ページで`const GAS_API_URL = window.GAS_API_URL_GLOBAL;`として`header.js`の値をそのまま使う共通化がされているので、GASのデプロイURLが変わった場合は`header.js`の`window.GAS_API_URL_GLOBAL`だけを更新すればよい。

**`header.js`** は各ページの`<body>`直後に`<script src="header.js"></script>`として読み込まれ、以下を担う。
1. ログインモーダル＋ヘッダーのHTMLを`insertAdjacentHTML('afterbegin', ...)`で同期的に挿入する。これは`<main>`がパースされる前に実行されるため、body先頭で同期的・無条件に実行する必要がある。
2. `DOMContentLoaded`のリスナーを登録し、共通フッターを`insertAdjacentHTML('beforeend', ...)`で追加する。ページ本体のコンテンツより後に来るようにするための処置。
3. 各ページが依存する共通のグローバル変数・関数を公開する: `window.appPassword`、`window.GAS_API_URL_GLOBAL`、`window.LOCATIONS`（移動先の場所一覧。`index.html`のフィルタと`form.html`の選択肢が両方ともここから生成される）、`window.formatDateToYMD()`、`window.requireLogin()`（未ログインならアラート＋`index.html`へリダイレクトし`false`を返す。`index.html`以外のログイン必須ページはDOMContentLoadedの先頭で`if (!window.requireLogin()) return;`を呼ぶ規約）、`window.globalLogin()`、`window.toggleGlobalMenu()`、`window.logout()`。新しい場所や日付整形処理を増やす際はページ側に書かず、ここに足すこと。
4. ヘッダー内の背景写真スライドショーを制御する（GASの`?action=get_photos`を取得し、2枚の絶対配置レイヤーをクロスフェードさせる）。

**認証モデル**: 個別のユーザーアカウントは存在しない。共有の合言葉1つを`localStorage['app_password']`に保存し、GASへのすべての呼び出しに`?password=...`（GET）または`password`フィールド（POSTボディ）として付与する。パスワードが誤っている場合サーバーは`{status: "auth_error"}`を返し、各ページはこれを受けて`localStorage.removeItem('app_password')`のうえ`index.html`へリダイレクトする、という規約になっている。新しいページ/呼び出しを追加する際も、別の認証フローを考案せずこのパターンに従うこと。

**アラート／確認ダイアログ**: ブラウザ標準の`alert()`/`confirm()`は使わない（オリジン名がタイトルに出てしまうため）。代わりに`header.js`が公開する`window.showAlert(message)` / `window.showConfirm(message)`（いずれもPromiseを返す自作モーダル、デザイントークン準拠）を使う。呼び出し元が非同期関数内でメッセージ表示後に画面遷移やリダイレクトを行う場合は`await`すること（表示直後に遷移してしまうのを防ぐため）。新しいページで確認・通知が必要になっても`alert()`/`confirm()`を直書きしないこと。

**GASとの契約**（呼び出し箇所とスプレッドシート実物から確認済み）: バックエンドのスプレッドシート「ExposureTest」には`Specimens`・`Episodes`・`Measurements`・`Embedment Test`・`Block-shear Test`・`Compression Test`のシートがあるが、GAS API（`doGet`/`doPost`、`sheet2API.gs`）が今のところ読み書きしているのは`Specimens`と`Measurements`のみ。他のシートはまだAPI/フロントエンドに繋がっていない。

- GET（`action`無し）: `{status, data: [...]}`。各要素は`Specimens`シートの列そのまま＝`specimen_id, material, status, current_location, effective_days, planned_days, next_measurements, expected_end`など。
- GET `?action=get_photos`: `{status, data: [{id, name, date}, ...]}`（Driveのファイルid。`https://drive.google.com/thumbnail?id=...`で表示）。
- GET `?action=get_measurements`: `{status, data: [{specimen_id, 測定日時, "重量(g)", 備考}, ...]}`。`Measurements`シートを丸ごと返す（specimen_id等の絞り込みはフロント側で行う）。index.htmlの重量推移グラフ（`showHistory()`）用に2026-09-01に追加。
- POST（`action`フィールドを持つJSON）: `"measurement"`（weight・note・measured_at。`Measurements`シートに1行追記し、`Specimens`の`next_measurements`を1週間後に更新）、`"episode"`（移動: new_location・condition・count_exposure・note）、`"upload_photo"`（filename・base64Data・contentType）。

**`materials.html`**だけはメインコンテンツをGASから取得していない — 実行時にGitHub Contents API経由でこのリポジトリ自身の`References_list/`フォルダを再帰的に辿って一覧表示している（スクリプト冒頭付近の`GITHUB_USERNAME`/`GITHUB_REPO`定数）。そのため参考PDFを追加する際は`References_list/`配下にコミット＆pushするだけでよい。

**index.htmlの一括操作**: 一覧テーブルの各行にチェックボックスがあり、複数選択すると`#bulk-action-bar`が表示される。「一括移動」は新しいGASアクションを追加しているわけではなく、既存の`episode`アクションを選択件数ぶん順番にPOSTしているだけ（`executeBulkMove()`）。バックエンド改修なしで複数件の移動をまとめて行える。

**写真と試験体IDの紐付け**: `photo.html`の試験体IDは任意（`#photo-specimen`、2026-11-30）。アップロード時のファイル名は`${specimenId}_${timestamp}.jpg`、指定しないときは`Photo_${timestamp}.jpg`（バックエンド側は任意のファイル名を受け付けるので変更不要）。ギャラリー表示側はファイル名の`_`より前を試験体IDとみなしてバッジ表示する（`Photo`始まりの古いファイルには表示しない）。

**割れの撮影（`crack.html`）**: 暴露後の試験体の割れを写真で測るための撮影ページ（2026-10-15追加）。撮影前のチェック（読むだけ。2026-11-30に入力必須をやめた）→ 試験体ID（`form.html`と同じhtml5-qrcodeのQR読み取りが既定、プルダウンも可。読めたIDはプルダウンの値に入れ、以降はプルダウンの値だけを見る）・段階（なぞる前／マーカーでなぞった後）→ 面（上面・側面A〜D。上から見て時計回り）ごとに撮影 → 撮影直後に解像度・ファイルサイズ・白飛び/黒つぶれ・EXIFの35mm換算焦点距離（20mm未満＝超広角をNG）と中央の等倍表示で確認してから保存、の流れ。`photo.html`と違い**縮小・再圧縮せず元のファイルをそのまま**既存の`upload_photo`アクションで送る（割れの画像解析に解像度が要るため）。保存先はGAS側で`_crack_`を含むファイル名だけ振り分け、修論フォルダ `Master_Thesis/data/Crack_Photos/試験体ID/`（大学アカウントのドライブ。GASを動かすGmailアカウントに編集者として共有）に入れる。一覧はGET `?action=get_crack_photos`。ファイル名は`試験体ID_crack_面コード_段階_日時.jpg`（例 `C3-180-H_crack_sideA_after_20261015_153000.jpg`）で、面ごとの撮影済み表示は`get_crack_photos`のファイル名から判定している。撮影は2通り（2026-10-16）：基本の「📷 撮影」は**ページ内カメラ**（三脚なしの手持ち撮影用。`getUserMedia`の映像に、面の縦横比のガイド枠（上面1:1、側面366:90）・3×3グリッドと、`devicemotion`の重力から出した水平計（2°以内で緑）を重ねる。上面も側面も地面に置いて真上から撮る前提で、水平計は常に「画面が水平か」を見る（`screen.orientation.angle`で横向きの軸を読み替え）。スマホを寝かせると自動回転が効かないので、縦画面のまま横持ちで撮る（下の「アプリの改善（2026-11-30）」参照。以前の全画面＋横向き固定は`?camera=full`）。静止画は`ImageCapture.takePhoto`でセンサー最大解像度、失敗時は動画の1コマ。EXIFが付かないので確認画面ではレンズの代わりに撮影時の傾きを出す）、予備の「カメラアプリで撮る」は従来の`<input capture>`。解析側は `L:\My Drive\Labo\Master_Thesis\script\crack_length\`。撮影の約束（2026-10-20決定）：マーカーはポスカ極細の濃いピンク（桃色）に統一、裏面の各辺に a〜d を書いて側面の向きを固定（上面は a の辺を画面の上）。「なぞる前」も記録用に全部撮る（2026-11-30 矢野さん。それまでは各暴露条件でランダムに2体だけだった）。工程の「済」はなぞった後の5面で決まり、なぞる前の有無は見ない。

**割れ撮影ページの試験体の選び方と重量（2026-11-24）**: 屋外暴露などQRコードのない試験体は長いプルダウンで選び間違えやすいので、「暴露条件から選ぶ」（条件→材種→試験体の大きなボタン。条件と材種は試験体IDの1・2番目の記号）に替えた。選んだIDもQRで読んだIDも隠しプルダウン`#crack-specimen`に入れ、以降の処理はその値だけを見る（変更時は`onSpecimenChanged()`）。既定では`status`が「暴露終了」で、なぞった後（after）の5面がそろっていない試験体だけを出す（チェックボックスで全部出せる）。また、調湿後の重量を測り忘れて加工してしまったことがあったので「③ 重量を測る」を足した。区分は「調湿後（加工前）」（備考に`CONDITIONED_NOTE_TAG`）と「取り出し直後（調湿前）」（まとまりB'のように調湿を待たずに撮る乾湿繰り返し用。目印なし＝暴露中の扱い）。送信は`form.html`と同じ`measurement`アクションで、通信エラー時は同じ`pending_submissions`に入れ、このページか`form.html`を開いたときに再送信する。入力ミスの確認は、取り出し直後は`form.html`と同じしきい値、調湿後は暴露中の最後の値から±10%（桁の打ち間違いを拾うため）。記録済みの判定は「調湿後の記録がある」か「割れ撮影を始めた日（写真のファイル名の日付）以降に測っている」で、未記録なら④の撮影欄に注意を出す。GASの変更は不要。

**木口の撮影（`crack.html?mode=koguchi`、2026-11-25）**: 支圧試験片の木口を撮り、平均年輪幅と髄・未成熟材の有無を読み取ってGLMMの共変量にする（研究課からの依頼。1124ゼミで、暴露条件の差が試験体ごとのばらつきに埋もれると指摘されたため）。割れ撮影と同じページの「木口（支圧試験片）」タブで、カメラ・ガイド枠・水平計・画質チェック・元画質での保存は共通（タブの切り替えはページの読み直し。モードは定数`MODE`／`IS_KOGUCHI`）。撮影の対象IDは`currentTargetId()`だけを見る（割れは`#crack-specimen`、木口は`selectedPieceId`）。木口モードでは重量欄・QR読み取り・段階を出さない。
- 試験片は`Specimens`シートにないので、`data/bearing_pieces.json`（`試験片一覧.xlsx`の「支圧」シートを`scripts/export_bearing_pieces.py`で書き出したもの。作成時に決まる列だけで、寸法や試験日は入れない）から「暴露条件→材種→パネル→S/W→番号」で選ぶ。暴露条件はパネルIDではなく「条件」列から取る（`CC-CLT-12-0x`は暴露なし扱い）。パネルや方向を変えると選択を外す（取り違え防止）。試験片一覧の割付が変わったらスクリプトを実行し直してcommitする（`..\..\.venv\Scripts\python scripts\export_bearing_pieces.py`）。
- 面は支圧面（`bearing`、半孔のある面）と、試験済みで読みにくいときの反対側の面（`opposite`）。ガイド枠は1:1、半孔を写真の上にそろえる。強軸Sは支圧面＝表層ラミナの木口、弱軸Wは支圧面の中層の木口から読む。これからの試験片は試験の前に撮る。定規は写さず、試験片の一辺（試験片一覧の実測寸法）から mm に換算するので、4辺が全部写るように枠いっぱいに撮る。
- ファイル名は`試験片ID_koguchi_面コード_日時.jpg`（例 `CC-CLT-03-01-S4_koguchi_bearing_20261125_153000.jpg`）。GASが`_koguchi_`を含む名前を`Master_Thesis/data/Strength_Test/photos_koguchi/パネルID/`に振り分け、一覧はGET `?action=get_koguchi_photos`。GASに貼るコードは`gas/koguchi.gs`。GASが対応していると確認できたとき（`koguchiApiReady`）だけ撮影・保存できる。確認前・通信失敗・エラー応答・試験体一覧が返ったときは止める（ギャラリーに紛れ込むのを防ぐ）。2026-11-30に本物のGASで、保存先と保存内容の一致を確認済み。

**アプリの改善（2026-11-30、研究課の依頼票）**:
- `form.html`：プルダウンをやめ、`picker.js`（暴露条件→材種→試験体）で選ぶ。送信の対象は`selectedIds`だけで、QRで読んだものもここに入る。重量測定は1体、移動は何体でも選べ、全件に同じ移動時刻を付けて1体ずつPOSTする。失敗した試験体だけ選択に残り、通信エラーは送信待ちに入る。
- `crack.html`：「5面を続けて撮る」（`sequence`。保存できたら次の面のカメラを開く。途中まで撮ってあれば残りの面だけ）。保存に失敗しても写真を捨てず確認画面に戻す。ガイド枠は`faceSize()`で決め、UVは366×244×90（366の辺がA・C面、表層の繊維方向が横）、ほかは366×366×90。撮影画面は`ResizeObserver`で実際の大きさに合わせて置き直す。撮影画面の「崩れ」は配置の計算ではなく、全画面・横向き固定・センサー許可のどれかの完了が返らず、カメラを開く前で止まるのが原因と見ている（実機の画面と同じ状態を模擬で再現。どれかは未特定）。**この3つはカメラを開く前に`await`しないこと。**
- **撮影画面は全画面表示を使わない**（2026-11-30に実機で向きを確認して既定にした。全画面だとAndroid Chromeの案内が必ず出るため）。縦画面のままスマホの上端を左にして横持ちし、ガイドと操作部だけ90°回して表示する。縦長のJPEGは、再圧縮せずEXIFの向きだけ書き換える（`rotateJpegLeft`。解析の`cv2.imdecode`も従う）。以前の全画面＋横向き固定は`?camera=full`で残してある。撮影画面の高さは`visibleHeight()`で決める（`100dvh`は全画面で実際より大きいことがあった）。
- 自動シャッターは優先度が低いので見送った。

**ダッシュボードの「やること」（`index.html`、2026-11-30）**: 開いてすぐ、やり残し（今／14日以内）を出す。判定は`dashboard-core.js`（`buildTodos`。テストあり）で、試験体・重量・割れ写真・`Strength_Log`から計算する。**読めていない記録からは何も言わず**、「確認できません」と出す（やり残しなしと思わせない）。加工済みかは、ShopBot加工の記録か、試験片を測った記録で判断する。検索は件数付きのボタンで、スマホは表の代わりにカード。見えなくなった試験体は選択も外す。設計は`docs/superpowers/specs/2026-11-30-dashboard-todo-design.md`。

**「作業」への一本化（2026-11-30）**: 移動・撮影・加工の記録・測定でページが違うのがややこしいので、`strength.html`（メニュー名「作業」）を入口にした。設計は`docs/superpowers/specs/2026-11-30-work-flow-design.md`。
- 回収と加工前の重量は、その場で記録する（GASの`episode`・`measurement`。送信待ちは`form.html`と同じ`pending_submissions`。送信待ちの間は済と数えない）。
- 撮影は`crack.html?from=work`を呼び出して戻る。撮る対象は`sessionStorage['work_task']`で渡し、一覧にない対象では撮らせない。保存できた写真は`work_shots`に入れ、写真の一覧に出るまで足して数える。`from=work`がなければ、撮影ページは今までどおり。
- 次の工程は「前の工程が済んでいて、今できる数（`ready`）がある最初の工程」。先に回収したパネルの作業が、期限前の未回収に隠れないようにするため。
- メニュー・下のナビ・フッターは`header.js`の`MAIN_PAGES`・`OTHER_PAGES`から作る。
- 共通の部品（`header.js`・`picker.js`・`*-core.js`）は`?v=`を付けて読み込む。**部品を変えたら全ページの番号を変える**（古いページと新しい部品が混ざると壊れるため）。
- 通し確認は`tests/browser-work.js`（ルート直下の、アプリでないページ〔例 `styles.css`〕を開いて実行する）。

**寸法の測る場所（2026-11-30 矢野さんが図で確認。各辺1か所）**: 定義と図は`dimension-guide.js`。入力画面で、測る辺だけに色を付けて出す。支圧は3辺とも約90 mmで、取り違えても値からは気づけない。変えるときは研究課の解析とそろえる。

| 試験 | 幅 | 厚さ | 長さ |
|---|---|---|---|
| 支圧（S・Wとも） | 半孔を横切る方向 | 半孔に沿う方向（3層が重なる方向。応力の計算に使う） | 力をかける方向（半孔の面 → 反対の面。半孔の底ではなく平らな所） |
| 縦圧縮（約20×20×60） | 残りの方向 | パネルの厚さ方向（層の重なる方向） | 繊維の方向（力をかける方向） |
| ブロックせん断（せん断面 約35×35） | 力と直角の方向 | ― | 力をかける方向（段差5 mmは含めない） |

**写真の裏送信（`photo-queue.js`、2026-11-30）**: 「作業」からの撮影は、続けて撮る → 一覧で確認 → 端末（IndexedDB）に残す → 裏で1枚ずつ送る。送る前に印（`attemptedAt`）を付け、応答が失われたものは、60秒以上おいて写真の一覧を確かめてから送り直す（GASは同じ名前でも二重に保存するため）。木口は、GASの対応を確かめてから送る。撮影ページを直接開いたとき（撮り直し用）は、今までどおりその場で送る。画面の確認などで本物へ送りたくないときは`sessionStorage['photo_queue_pause']`を入れる。

**強度試験の記録（`strength.html`、2026-11-30）**: 条件ごとに 回収 → 割れ撮影 → ShopBot加工 → 詳細な加工 → 木口撮影 → 重量 → 寸法 → 白塗り（DIC） → ゲージ貼り（縦圧縮） → 全乾（含水率） → 試験 を記録する。重量・寸法は1体1画面の片手入力。設計は`docs/superpowers/specs/2026-11-30-strength-input-design.md`。
- 重量・寸法は試験ごと（支圧・ブロックせん断・縦圧縮・含水率）に進み具合を出し、試験ごとに続けて入力する（パネルをまたぐ。2026-12-02 矢野さん。`measureByTest`）。重量はブロックせん断も測る（同日）。ブロックせん断は上下の接着層（-U・-L）が1個の階段なので、重量は階段1個で1回量り、`target_id`は階段のID（例 `NE-CLT-00-03-B1`。`weightTarget`／`weightUnits`）。取り込みは-U・-Lの両方の行に同じ値を書く（同日 矢野さん・研究課）。寸法・試験は接着層ごと。xlsxのブロックせん断に`重量_g`列がない間は、取り込みスクリプトは取り込まずに知らせる（`OPTIONAL_COLUMNS`）。
- 工程8「白塗り（DIC）」（2026-12-02 矢野さん）：DICの支圧と、ブロックせん断は階段1個（`paintUnits`）。`stage`が`paint`、`item`が`date`。条件の中で日付を選び、試験片を選んでまとめて記録。重量・寸法の入力画面では、DICの試験片に「DIC：白塗り用に取り分ける」と出す（測るときに取り分けたいため）。試験の記録で、DICなのに白塗りがない／試験の2日前より後に塗った（`paintTooLate`、計画書の決まり）ときは知らせる。取り込みは白塗り日の列（ブロックせん断は-U・-Lの両方）。以前「白塗り日は記録しない」としたのを、同日に変えた。
- 工程9「ゲージ貼り（縦圧縮）」（2026-12-02 矢野さん、研究課の依頼票。つけ間違いをなくすため）：xlsx「縦圧縮」の`ゲージ`列が○の45本（`piece.gauge`、`gaugeTargets`）。`stage`が`gauge`、`item`が`faces`（"2"・"1"・"0"＝2面／1面だけ／貼らない。備考に理由）で済、`date`（貼った日。貼らないときは付けない）。○でない試験片はチェックで出せ、選ぶと確認を出す。重量・寸法の入力中は「ゲージ：取り分ける」、試験の記録で貼った記録がなければ知らせる。取り込みは「ゲージ貼り日」「ゲージ枚数」列（同日に研究課が足した）、理由はメモ列に「ゲージ：…」を足す。ゲージの品番は東京測器研究所 LFLAB-10-11-1LJCT-F。
- 工程11「試験」（2026-12-02 矢野さん）：`stage`が`test`、`item`が`date`（試験日 "YYYY-MM-DD"。あれば試験済み）・`mode`（破壊形態。「その他」の内容は備考）・`woodfailure`（ブロックせん断の木部破断率 0〜100%）。そろって済。含水率は試験しない。破壊形態の選択肢は`strength-core.js`の`FAILURE_MODES`（支圧は計画書どおり、縦圧縮・ブロックせん断は私の案を矢野さんが採用）。前に試験したものは「まとめて試験済み」で試験日だけ付けられる。支圧は木口の写真がなければ確認を出す。白塗り日は工程8で記録する。任意のメモ（`item`が`memo`。済かどうかに関わらない）は、取り込みでxlsxのメモ列の後ろに「／試験時：…」と足す（手で書いた内容は消さない。前に足した内容と違えば書かずに知らせる。`MEMO_PARTS`）。取り込みは試験日・破壊形態（その他は「その他（内容）」）・木部破断率_%。試験の写真（任意、何枚でも。2026-12-02）は記録画面の「📷 試験中／破壊後／節」で撮り、名前は`試験片ID_test_種類_日時.jpg`。写真の裏送信（`photo-queue.js`）で縮小せずに送り、GASが`_test_`を含む名前を`Strength_Test/photos/`（手で撮った「_破壊形態.jpg」「_節.jpg」と同じフォルダ）に入れる。一覧はGET `get_test_photos`。木口と同じく、GASの対応を確かめてから送る（対応前は端末に残る）。GASの置き換えは`C:/Users/pinky/UTokyo/Labo/GAS/sheet2API_20261202_testphoto.gs`。
- 条件の一覧（2026-12-02 矢野さん、案C）：条件が増えても見やすいよう「今できる（`next`あり）／待ち（回収予定日順の1行）／すべて済（たたむ）」に分け、上に工程ごとの絞り込みボタン（今できる条件の数。`stageFilter`。条件を開くとその工程から、一覧に戻っても絞り込みは残る）。ホームから来たときの`conditionFilter`は今までどおり。条件を押すと、画面を替えずにその場で工程が開く（同日 矢野さん。開くのは一度に1つ。`toggleCondition`、中身は`fillStages`、開いた条件の見出しを画面の上へ）。開いている条件は、開いたときのまとまり（`pinnedGroup`）と絞り込みの一覧に置いたままにする（入力の途中で済になって動いたり消えたりしないように）。試験の一覧・数字の入力・まとめて記録は別画面のまま。
- 記録はスプレッドシートの`Strength_Log`（`entry_id, recorded_at, target_id, stage, item, value, note`）に**追記だけ**する。同じ項目は`recorded_at`が新しい行が正、空の値は取り消し。今の状態は`strength-core.js`が記録の全体から計算する（テストは`node --test "tests/*.test.js"`、画面の通し確認は`tests/browser-strength.js`）。
- 回収は`Specimens`の`status`、割れ撮影は写真のファイル名（なぞった後の5面）から自動で済になり、`Strength_Log`には書かない。ShopBot加工の記録があるパネルは、どちらも済とみなす。
- GASはPOST `strength_log`（`entries`をまとめて送る。同じ`entry_id`は二重に書かない）とGET `get_strength_log`。送信待ちは`localStorage['strength_queue']`で、`form.html`の`pending_submissions`とは別。
- 試験片の一覧は`data/strength_pieces.json`（`scripts/export_strength_pieces.py`）。公開リポジトリなので重量・寸法は入れない。割付が変わったら`export_bearing_pieces.py`と両方を実行し直す。
- NE-CLT（追加）（CC-CLT-12-01〜03）は取りやめになったので、一覧の書き出しで除いている（`EXCLUDED_CONDITIONS`。2026-11-30 矢野さん）。xlsxと記録は消していない。
- 試験しない試験片（紛失・加工中の破損など）は、研究課がxlsxのメモの先頭に「【なし】」を付ける。書き出しの2つのスクリプトはその行を除く（`DROPPED_MARK`。2026-12-02〜。CS-CLT-03-01の支圧8体は紛失、OD-CLT-03-02-S9・W9はビスが埋まった）。取り込みスクリプトは除かない（記録があれば今までどおり書く）。
- `試験片一覧.xlsx`への取り込みは`scripts/import_strength_log.py`（**実行は研究課**。付けなければ表示だけ、`--write`で空欄にだけ書く、`--update`で前に取り込んだ値を測り直した値に更新。テストは`python -m unittest discover tests`）。書く前にバックアップを取り、狙ったセル以外が変わっていないかを確かめてから置き換える。アプリより前に加工した条件（`CUT_BEFORE_APP`）は、登録した日が加工した日ではないので加工日を書かない。含水率の測定日は、取り込む重量を測った日を書く。
- 含水率の試験片（75角と中央の残材）は寸法を測らず、乾燥前の重量（`weight`）と全乾重量を記録する（2026-11-30 矢野さん）。乾燥中の重量（`dry`）は何回でも記録し、「全乾にする」（`drydone`。値は重量、備考は量った日時）で確定する。目安は、乾燥を始めて3日後以降に約6時間（判定は5時間以上）おいて量った2回の差が0.5%以下（2026-11-30 矢野さん。`dryVerdict`。3日は乾燥前の重量を測った時刻から数える。満たさなくても、確認のうえ全乾にできる）。**`drydone`だけをxlsxに取り込む**（乾燥途中の値が全乾重量にならないように）。
- 2026-11-30に、xlsxの重量80体分を移した（`entry_id`が`xlsx-20261130-`で始まる行。測定日は不明）。`stage`が`test`の行は確認用で、消してよい。
- 備考が「加工日不明」の行は、まとめて記録したもの（加工日として使わない）。

**GASに貼るコードを書くときの注意（2026-11-30）**: GASの現物を見ずに変数名を決めつけて案内し、試験体一覧・重量履歴・写真の保存を全部止めてしまった。必ず現物を確認し、`sheet2API.gs`全体の置き換えファイルを作って模擬環境で動かしてから渡す。合言葉を含むので、公開リポジトリではなく`C:/Users/pinky/UTokyo/Labo/GAS/`に置く。

**通信エラー時の送信待ちキュー**: `form.html`の`submitData()`がネットワークエラーで失敗すると、送信内容を`localStorage['pending_submissions']`に退避し（`queuePendingSubmission()`）、次回のページ読み込み時や`online`イベント発火時に自動で再送信を試みる（`flushPendingQueue()`）。屋外の電波が弱い場所での入力を想定した仕組み。

**重量の入力ミスの確認（`form.html`）**: 重量測定を送信する前に、`get_measurements`で取った同じ試験体の前回値と比べ、変化率が条件ごとのしきい値（`WEIGHT_CHANGE_LIMIT_PERCENT`：CS 1%、CC 4%、OD 5%、その他 3%。2026-10時点の実測の最大変化から決めた）を超えたときだけ`showConfirm`で確認を出す（2026-10-16追加。恒温恒湿で+2.9%の入力ミスがあったため）。前回値はページを開いたときに1回取り、送信に成功した値もページ内で追記する。取得できないとき（オフライン）は確認を飛ばして送信する。

**調湿後（加工前）の重量（`form.html`）**: 暴露を終えて回収した試験体は、26℃65%RHの恒温室で十分に調湿してから支圧試験体に加工する。その加工前の重量は、重量測定フォームの「測定の区分」で「調湿後（加工前）」を選んで送る（2026-10-20追加）。`Measurements`シートに区分の列がなく、GASも変えていないので、備考の先頭に`header.js`の`window.CONDITIONED_NOTE_TAG`（`【調湿後】`）を付けて見分ける（判定は`window.isConditionedMeasurement(row)`）。調湿後の値は入力ミスの確認をせず、前回値との比較からも外す。index.htmlの履歴グラフでは暴露中の線とつなげず、黒いひし形で示す。GASの`measurement`アクションは区分に関係なく`next_measurements`を1週間後に更新する。修論の書き出し（`Master_Thesis/script/export_exposure_data.py`）はこの目印から`測定区分`列（暴露中／調湿後）を作り、Rの重量変化グラフは「暴露中」だけを描く。目印の文字を変えるときは、この3か所をそろえる。

**測定時刻の記録（2026-10-23）**: 2026-10-23までは GAS が `Utilities.formatDate(now, "Asia/Tokyo", "yyyy/MM/dd")` で日付だけを`Measurements`に書いていたため、それ以前の測定は時刻が残っていない（乾湿繰り返しの湿度切り替えと測定の前後関係を見るのに時刻が要ると分かった）。`form.html`は送信ボタンを押した時刻を`measured_at`（ISO文字列）としてPOSTに入れ、GAS（`sheet2API.gs`の`measurement`処理）がそれを`yyyy/MM/dd HH:mm`で書く。送信待ちキューから後で再送信されても、押した時刻で残すため。`Episodes`の日付は`recalcdays.gs`などが暴露日数の計算に使うので日付だけのままにしてある。シートは書き込んだ「2026/10/23 16:04」を日付型に変換して持つ（それまでの「2026/10/23」も日付型で、時刻は0:00）。`get_measurements`は日付型のセルを`formatDate`で文字列にして返すので、時刻が0:00でない値だけ`yyyy/MM/dd HH:mm`で返すようにした（GAS側。当初は`yyyy/MM/dd`固定で、シートに時刻が入っても返ってこなかった）。測定日時を読む側（`form.html`の`parseMeasuredDate`、`index.html`、`export_exposure_data.py`の`to_jst`）は日付だけと時刻付きの両方を受ける。GAS の実行ログ（「実行数」）は過去7日分しか残らないが、doPost の開始時刻から直近の測定時刻を復元できる（10/23の9件はこれで復元した）。

**移動の時刻（2026-10-27）**: 乾湿繰り返しの試験体を取り出したのが湿度切替のどの段階かを後でチャンバーのログと照らすため、移動（`episode`）にも時刻を残す。`Episodes`の日付列は暴露日数の計算に使うので日付のまま変えず、フロント側で備考の先頭に`【移動 yyyy/MM/dd HH:mm】`を付ける（`header.js`の`withMoveTime`。`form.html`の移動フォームと`index.html`の一括移動の両方。一括移動はボタンを押した時刻を全件に付ける）。GASの変更は不要。

**重量推移グラフ**: index.htmlの各行にある「📈 履歴」ボタン（`showHistory(specimenId)`）から、Chart.js（CDN）で試験体ごとの重量推移を線グラフ表示する。データはGET `?action=get_measurements`で取得し、`let allMeasurements`にページ内キャッシュ（初回クリック時に1回だけ取得、「データを更新」ボタンでクリアされ次回取得し直す）。GAS側のこのアクションは2026-09-01にユーザー自身がスプレッドシートの実データを見ながら追加・デプロイした。

**GAS本体のソースはこのリポジトリに含まれない**: バックエンドはGoogle Apps Scriptプロジェクト側で管理されており、`git clone`しても見えない。中身を確認・変更する必要がある場合はユーザーに共有してもらうこと。**Apps Scriptのウェブエディタをブラウザ自動操作で直接編集するのは避けること** — 過去に特殊キー名（例:「Page_Down」）がキー入力として認識されず、コード編集領域にリテラル文字列として挿入されてしまい、本番スクリプトを一時的に壊しかけた事故がある（`Ctrl+Z`で復旧済み）。閲覧のみ（`get_page_text`やスクリーンショット）に留め、スクロールはページ内リンクや`PageDown`ではなく安全な手段（クリック＋矢印キーなど動作確認済みの方法）を使うこと。

## デザインシステム

- `styles.css`は全ページで読み込まれ、Googleフォント「Inter」「Inter Tight」（`DESIGN.md`のSeline系デザインシステムにおけるRoobertの代替、大見出しには`.font-display`クラスを付与）と、いくつかの小さな自作ユーティリティ（`.grain-line`、選択範囲/スクロールバーの配色）を定義している。それ以外はすべてインラインのTailwindユーティリティクラスで、コンポーネントライブラリや`tailwind.config`は存在しない。
- 配色は`DESIGN.md`のトークンに準拠（2026-09-01に全ページ移行済み）: 中立色はTailwindの`stone-*`スケールがそのままトークンと一致する（`stone-50`=Stone Canvas、`stone-300`=Stone Muted、`stone-400`=Ash Gray、`stone-500`=Warm Gray、`stone-900`=Soot、`stone-950`=Ink Black）ためTailwindクラスをそのまま使う。唯一の彩度アクセントはシアン（`bg-[#3ba6f1]`＝Cyan Signal、`text-[#3398e1]`＝Cyan Edge、`bg-[#c1e1f7]`＝Sky Wash）で、旧来のamber/slate系クラスの代わりに使う。ボタンは`rounded-full`のピル型、カードは`rounded-[10px]`、入力欄は`rounded-[6px]`、カード影は`shadow-[0_4px_16px_rgba(0,0,0,0.05)]`、モーダル等の強調影は`shadow-[0_12px_45px_rgba(17,12,46,0.12)]`。ただし状態バッジ・警告文・緊急連絡ボタンなど意味を持つ色（`emerald-*`=正常稼働、`red-*`=警告・危険・緊急）はDESIGN.mdの単色主義の例外として残してある — 新しい装飾用アクセントとしてこれらを増やさないこと。`blue-*`/`indigo-*`/`gray-*`クラス（Tailwindのデフォルト彩度違い）は使わず、シアンは必ず上記の`#3ba6f1`/`#3398e1`のアービトラリ値で指定すること。
- ヘッダー（`header.js`）は固定高さ（`h-40 md:h-60`）の`position: relative`要素で、タイトルバーの背面に絶対配置の写真スライドショーがあり、ドロップダウンメニュー（`#global-mobile-menu`）はその固定高さの下にはみ出す前提で配置されている。**外側の`<header>`要素に`overflow-hidden`を付けないこと** — メニュー下半分がクリップされてクリックできなくなる。何かをクリップする必要がある場合（スライドショー写真など）は、既に`overflow-hidden`を持つ内側の`#header-slideshow`div側に限定すること。タイトルバー＋メニューを内包するラッパーdivは、直後に続く`.grain-line`（ヘッダー下端のシアン区切り線）より必ず高いz-index（`z-30`）を持たせること — 同値だとDOM順で後にある`.grain-line`が（子要素の`z-50`に関わらず）ラッパー全体の上に重なり、開いたメニューを線が横切って見えるバグになる。
- ページ背景（`html, body`、全ページ共通）には方眼紙風の極薄グリッド（`rgba(28,25,23,0.035)`の1pxライン、32px間隔）を敷いている。DESIGN.mdの単色主義・パターンは「グラデーション/グラスモーフィズム/装飾的なカラーウォッシュ禁止」だが、これは無彩色の構造的テクスチャなのでその制約には抵触しない、という判断。新たな装飾（別のグラデーションや彩度のある背景）を足す前にこの制約を思い出すこと。

## 更新履歴

### 2026-09-01: DESIGN.md（Seline系デザインシステム）に基づくUI刷新
- リポジトリ直下に追加された`DESIGN.md`（Selineというアナリティクス系SaaSの配色・タイポグラフィ・コンポーネント仕様）に沿って、全ページ（`index.html`/`form.html`/`photo.html`/`calendar.html`/`materials.html`/`howtouse.html`/`contact.html`）と`header.js`/`styles.css`の配色・角丸・シャドウ・フォントを刷新した。詳細なトークン運用ルールは上の「デザインシステム」節に反映済み。
- 判断: 状態バッジ（暴露期間中=emerald）・警告文・緊急連絡先ボタンなど**意味を持つ色**（emerald/red）はDESIGN.mdの単色主義（シアンのみが彩度アクセント）の例外として維持し、装飾目的のamber/slateアクセントのみシアンに統一した。
- `theme.css`・`variables.css`・`tokens.json`（同時に追加された未追跡ファイル）はDESIGN.mdと同一トークンをTailwind v4/CSS変数/Design Tokens JSON形式でエクスポートしただけの添付ファイルで、どのHTMLからも読み込まれていないことを確認済み（今回リポジトリに追加）。
- パスワード認証後の実画面（一覧テーブル・一括移動バー・重量測定履歴モーダル・ドロップダウンメニュー・form/photo/calendar/materials/contact各ページ）をローカルサーバー＋ブラウザ操作で目視確認済み。
- コミット`cb02714`でpush済み。

### 2026-09-01: 背景テクスチャ追加・ヘッダーメニューのz-index修正・alert/confirmの自作モーダル化
- 「白背景が寂しい」というフィードバックを受け、`styles.css`の`html, body`に方眼紙風の極薄グリッド背景を追加（詳細は「デザインシステム」節）。DESIGN.mdのグラデーション/カラーウォッシュ禁止ルールには抵触しない無彩色テクスチャとして採用。
- ハンバーガーメニューを開いたときにヘッダー下端の`.grain-line`（シアンの区切り線）がメニューの上に重なって見えるバグを修正。原因はタイトルバー＋メニューのラッパーdivと`.grain-line`が同じ`z-20`だったため、DOM順で後にある`.grain-line`側が全体を覆っていたこと。ラッパー側を`z-30`に上げて解消（`header.js`）。
- ブラウザ標準の`alert()`/`confirm()`はページのオリジン名（例:「pinkycatchu.github.io says」）がダイアログタイトルに出てしまい消せないため、`header.js`に自作の`window.showAlert()`/`window.showConfirm()`（Promiseベース、デザイントークン準拠のモーダル）を追加し、全ページの呼び出し箇所を置き換えた。運用ルールは上の「アーキテクチャ」節に追記済み。
- ローカルサーバー＋ブラウザ操作で、背景グリッドの表示・ハンバーガーメニューの重なり解消・自作アラートダイアログの表示（オリジン名タイトルが出ないこと）を目視確認済み。
