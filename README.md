# Network Room Lab

「文部科学省の学習指導要領ページを見る」という大きな目的に向かって、情報ネットワークを役割ごとに動かす体験型Webアプリケーションです。一人なら6つの機器を順番に、授業では仲間と役割分担して、Webページが表示されるまでの通信と原因調査を体験できます。

`Network_Room_Lab_設計書_v0.9.docx` をもとに、Cloudflare Workers、Static Assets、SQLite-backed Durable Objects、WebSocket Hibernationを使って実装しています。

[班での進め方・復帰方法・参考にした公開資料](docs/classroom.md)

## 主な機能

- 6文字の部屋コードによる授業ルーム作成・参加
- 1回の操作で最大10部屋を作り、各班を2〜6人に設定できる教員用一括作成
- 作成した全部屋のコード一覧・一括コピー・教員として開く操作を同じ画面に集約
- 2〜5人班では、担当者がいない機器の通信段階を班全員で操作できる少人数対応
- 部屋コード不要で全6役を順番に体験できる、自己ペースのひとり学習モード
- 学習状態に合わせて「次にやる1操作」「終わった後」「操作場所」を示し続ける学習コーチ
- 主要課題を先に表示し、全体図・履歴・用語集は必要なときだけ開ける初学者向け画面構成
- PC、無線AP、L2スイッチ、ルータ、DNS、Webサーバを「目的→情報→操作→結果→説明」の1画面1行動で順番に体験する初学者向け役割学習
- 「DNSサーバへIPアドレスを聞く往復」と「Webサーバへ学習指導要領ページを取りに行く往復」を、行き・帰り・現在地付きで示す詳細な経路図
- 画面情報ごとのやさしい意味、身近な例、任意ヒント、説明の書き出し支援、教室内での説明共有
- IPアドレス・同じネットワークの範囲・MACアドレス・機器番号と差込口の対応表・ルータの道案内・DNSの登録内容・Webページ要求の読み方と確認手順
- `easy_Packet`の教材要素を統合した模擬ターミナル（ipconfig、arp、nslookup、ping、traceroute、HTTPS）
- 「目的を読む→予想する→確認コマンドを実行する→結果を見る→自分の言葉で説明する」を繰り返すコマンド実験
- 同じ部屋の学習者が説明を共有し、着目点の違いを読み比べられる「みんなの説明」
- 操作中にその場で開ける、具体例付きのやさしいネットワーク用語集
- 6つの機器役割の自動割り当てと教員による再割り当て
- 入室、役割確認、機器構成、IP設定、通信実験、障害診断、振り返りの7フェーズ
- ARP、DNS、TCP、TLS、HTTPSを17ステップで進めるプロトコル実験
- レイヤ別パケット表示、TTL、担当者別の観察範囲
- 回線断、DNS停止、GW誤設定、証明書エラーなど7種類の障害注入
- ping、nslookup、traceroute、HTTPS確認による診断
- リアルタイムの参加状況、教員メッセージ、イベント履歴
- 振り返り回答と授業記録のCSV／JSON出力
- 教員・参加者トークン、役割・フェーズ別権限、入力検証
- 初学者向けの手順ガイド、用語説明、やり直しやすい操作設計
- Tailwind CSSを使ったライト・ダーク両対応のレスポンシブUI

## 構成

```text
React + Vite + Tailwind CSS (Static Assets)
          │ REST / WebSocket
Cloudflare Worker
          │ room code → Durable Object
RoomDurableObject (SQLite + WebSocket Hibernation)
```

部屋ごとに1つの Durable Object を使用し、参加者、状態、イベント、共有説明、振り返り、スナップショットをSQLiteへ保存します。WebSocket接続が休止している間も接続情報を保持できるため、教室内のリアルタイム更新を低コストで継続できます。

## 必要環境

- Node.js 20.19以上、または22.12以上
- pnpm 10以上
- Cloudflareへデプロイする場合はWranglerでログイン済みであること

## 開発

```bash
pnpm install
pnpm dev
```

`pnpm dev` はフロントエンドをビルドしてからWorkerを起動します。表示されたローカルURLをブラウザで開いてください。画面だけをViteで開発する場合は `pnpm dev:ui` を使えますが、APIは別途Workerを起動する必要があります。

## 検証

```bash
pnpm check
pnpm deploy:dry
```

`pnpm check` はTypeScript、Cloudflareバインディング型、ドメインロジック、Worker／Durable Object統合テストを実行します。`pnpm deploy:dry` は本番用アセットのビルドとWranglerのドライランを行います。

Playwright と Chromium を利用できる環境では、ビルド後に次の試験を1本ずつ実行します。`BROWSER=webkit` でWebKitに切り替えられます。ローカルの空きポートを使用し、DNS応答を固定してブラウザの外向き通信を遮断します。

- `node test/theme.browser.cjs` で共通のロゴ・制作リンク・明暗切替、保存制限、授業の再入室と知識確認の選択状態を確認します。
- `node test/classroom.browser.cjs` で教員・参加者・ひとり学習の基本操作を確認します。
- `node test/lesson.browser.cjs` で役割分担、切断と再入室、17段階の通信、障害診断、振り返り、2人の班に4人が合流した後の再実験と同時提出を確認します。
- `node test/evidence.browser.cjs` で障害を変更し、代行と復帰、下書きと通信記録の対応、振り返りでの遅れた提出と照合を確認します。
- `node test/return.browser.cjs` で同じ表示名の2人の担当交代、診断説明の訂正、共有端末での再入室と新規登録を確認します。
- `node test/transfer.browser.cjs` で一括作成の中断、役割交代、通信のやり直し、名前解決とページ取得の切り分け、CSVの内容を確認します。

## デプロイ

```bash
pnpm deploy
```

初回デプロイでは `wrangler.jsonc` のマイグレーションによりSQLite-backed Durable Objectクラスが作成されます。秘密情報の事前登録は不要です。部屋データは作成から30日後を有効期限として記録します。

## API

| メソッド | パス | 用途 |
| --- | --- | --- |
| `GET` | `/api/health` | ヘルスチェック |
| `POST` | `/api/rooms` | 部屋作成 |
| `POST` | `/api/rooms/:code/join` | 学習者の参加 |
| `GET` | `/api/rooms/:code/snapshot` | 最新状態の取得 |
| `GET` | `/api/rooms/:code/events?after=N` | 差分イベント取得 |
| `POST` | `/api/rooms/:code/actions` | 授業操作の実行 |
| `GET` | `/api/rooms/:code/socket` | リアルタイム接続 |
| `GET` | `/api/rooms/:code/export` | CSV出力（`?format=json` でJSON） |

認証が必要なREST APIには `Authorization: Bearer <token>` を指定します。ブラウザ版ではトークンをURLへ含めず、端末の `localStorage` に保存します。

## 実装上の前提

- 作成時に指定したホスト名をDNS over HTTPSで問い合わせ、公開IPv4アドレスを取得します。経路や診断結果は教材内で再現します。
- 題材のURLには文部科学省の公開ページを使用しますが、ページ本体の取得は模擬動作であり、実際の文部科学省サイトへは接続しません。
- 部屋コードは共有用識別子で、権限は教員・参加者ごとの推測困難なトークンで判定します。
- 学習者には注入した障害名を明かさず、観測できる症状のみを表示します。
- 本番運用ではCloudflareのログ保持、データ保持、アクセス方針を学校の規程に合わせて設定してください。
