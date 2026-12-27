/**
 * 知識確認クイズ（8月の基礎・9月のIP演習・第5〜10回）
 *
 * 出題方針：用語の暗記ではなく、授業で繰り返し扱った「混同しやすい対」を切り分けられるかを見る。
 * 授業のまとめを、条件を明示した具体的な場面の判断に置き換えている。
 *
 * この配列をアプリと知識確認用スライドの共通の正本とする。
 * スライド用問題一覧はここから生成し、別の手入力の問題文を作らない。
 */

export type QuizAreaId = "lan" | "address" | "rate" | "routing" | "packet" | "web" | "storage" | "protocol" | "auth";

export interface QuizArea {
  id: QuizAreaId;
  /** 対応する回番号 */
  lesson: number;
  label: string;
  /** その回のまとめが掲げる、最も外せない区別 */
  keyDistinction: string;
}

export interface QuizQuestion {
  id: string;
  area: QuizAreaId;
  /** 設問文。答えを先に言わない */
  prompt: string;
  choices: string[];
  /** choices の index */
  answerIndex: number;
  /** なぜそれが正解かを一行で */
  explanation: string;
  /** 受講者は先生なので、生徒のつまずき方を添える */
  stumble: string;
  /** 解説の根拠となる公開一次資料・公式文書 */
  sources?: string[];
  /** 教材制作用の知識一覧への参照 */
  knowledgeIds?: string[];
}

export const QUIZ_AREAS: QuizArea[] = [
  { id: "lan", lesson: 3, label: "LANとネットワーク機器", keyDistinction: "LANにつながる ≠ インターネットにつながる" },
  { id: "address", lesson: 5, label: "IPアドレスと設定", keyDistinction: "自分のアドレス ≠ 外へ渡す相手" },
  { id: "rate", lesson: 3, label: "通信量・速度と誤り検出", keyDistinction: "誤りに気付く ≠ 元に戻せる" },
  { id: "routing",  lesson: 5,  label: "ルーティングプロトコル",      keyDistinction: "転送 ≠ 経路制御" },
  { id: "packet",   lesson: 6,  label: "パケット通信と通信品質",      keyDistinction: "届く ≠ 正しくそろう" },
  { id: "web",      lesson: 7,  label: "Webページが表示されるまで",    keyDistinction: "名前を調べる ≠ 運ぶ" },
  { id: "storage",  lesson: 8,  label: "Webサービスの処理・保存・共有", keyDistinction: "画面で動いた ≠ 保存された" },
  { id: "protocol", lesson: 9,  label: "通信のプロトコルと階層",      keyDistinction: "TCPの役割 ≠ UDPの役割" },
  { id: "auth",     lesson: 10, label: "電子署名と認証",             keyDistinction: "作る鍵 ≠ 確かめる鍵" },
];

const QUESTION_ITEMS: QuizQuestion[] = [
  // 8月の基礎と9月のIPアドレス演習を、同じ確認に含める。
  {
    id: "lan-1", area: "lan",
    prompt: "学校のインターネット接続だけが止まった。校内LANと校内ファイルサーバーは正常で、IP設定も済んでいる。起こり得ることはどれか。",
    choices: ["校内ファイルのやり取りも必ず止まる", "校内ファイルは使えるが、校外のWebサイトには接続できない", "LANが正常なら校外にも必ず接続できる", "校内LANは自動的に携帯電話回線へ変わる"],
    answerIndex: 1,
    explanation: "校内の通信と、校外へ出る通信は通る機器や回線が違う。LANが動いていることとインターネットへ接続できることを分けて確かめる。",
    stumble: "Wi-Fiの接続表示だけを見て、インターネットまで通じたと判断する。",
  },
  {
    id: "lan-2", area: "lan",
    prompt: "二つの異なるIPネットワークの間で、宛先IPアドレスを基にパケットを転送する機能はどれか。",
    choices: ["ONUによる光回線の終端", "アクセスポイントによる無線接続", "ルーターによる中継", "L2スイッチによる同一LAN内の中継"],
    answerIndex: 2,
    explanation: "ルーターは異なるIPネットワーク間を中継する。家庭用の一台にWi-Fiやスイッチの機能が一緒に入っていても、それぞれの役割は別である。",
    stumble: "家庭用ルーターの外見から、Wi-Fiを出すことだけがルーターの仕事だと考える。",
  },
  {
    id: "lan-3", area: "lan",
    prompt: "同じLANのPCをL2スイッチにつないだ。学習済みの転送表からフレームの送り出すポートを選ぶとき、主に参照する宛先情報はどれか。",
    choices: ["宛先MACアドレス", "Webページのタイトル", "DNSのドメイン名", "利用者のログイン名"],
    answerIndex: 0,
    explanation: "L2スイッチは宛先MACアドレスと転送表を基にポートを選ぶ。宛先が未学習の場合やブロードキャストなど、複数のポートへ転送する場合もある。",
    stumble: "スイッチもルーターも、同じアドレスと同じ表で転送すると考える。",
  },
  {
    id: "lan-4", area: "lan",
    prompt: "光回線、ONU、ルーター、アクセスポイントを使う構成で、ONUが主に担う役割はどれか。",
    choices: ["Webページの保存", "ドメイン名の名前解決", "利用者の本人確認", "光回線の終端と信号の変換"],
    answerIndex: 3,
    explanation: "ONUは光回線を終端し、光側と端末側のインターフェースの間で信号を変換する。経路制御、無線接続、DNSは別の機能である。",
    stumble: "接続図に並んだ箱を、すべて同じ中継機器として覚える。",
  },
  {
    id: "lan-5", area: "lan",
    prompt: "教室で無線LANが不安定になった。すぐ隣ではつながるが、壁を挟んだ席では切れやすい。最初の調査として適切なのはどれか。",
    choices: ["IPv6に変えれば必ず速くなると判断する", "壁・距離・電波の混雑と受信状態の関係を比べる", "暗号化を外せば安全に解決すると判断する", "Webサイトの本文を書き換える"],
    answerIndex: 1,
    explanation: "無線では壁や距離、同じ周波数帯の利用などが通信に影響する。条件を一つずつ変え、どの席・どの時間に再現するかを記録する。",
    stumble: "無線の不調を、インターネット全体の故障やIPアドレスだけの問題にしてしまう。",
  },
  {
    id: "address-1", area: "address",
    prompt: "IPv4の192.168.10.20は、8ビットの値を四つ並べた表記である。IPv4とIPv6のアドレスの長さはどれか。",
    choices: ["IPv4は4ビット、IPv6は6ビット", "IPv4は32ビット、IPv6は64ビット", "IPv4は32ビット、IPv6は128ビット", "IPv4もIPv6も32ビット"],
    answerIndex: 2,
    explanation: "IPv4は8×4＝32ビット、IPv6は128ビット。IPv6のアドレス空間は大きいが、それだけで通信が必ず速くなったり安全になったりするわけではない。",
    stumble: "ドットで区切った数の個数をビット数と混同する。IPv6という名前だけで速度や安全性を判断する。",
  },
  {
    id: "address-2", area: "address",
    prompt: "Aは192.168.10.20/24、Bは192.168.10.30/24、Cは192.168.30.80/24である。設定上、Aと同じIPネットワークに属するのはどれか。",
    choices: ["Bだけ", "Cだけ", "BとCの両方", "BもCも属さない"],
    answerIndex: 0,
    explanation: "/24では先頭24ビットがネットワーク部。AとBは192.168.10.0/24、Cは192.168.30.0/24に属する。ただし、実際に通信できるかは配線やVLAN、アクセス制限なども関係する。",
    stumble: "最初の192.168だけで同じと判断する。またはホスト部まで一致しなければ違うと判断する。",
  },
  {
    id: "address-3", area: "address",
    prompt: "PCは192.168.10.20/24、デフォルトゲートウェイは192.168.10.1。特別な経路設定はない。192.168.30.80へ送るとき、LAN内で最初に渡す相手はどれか。",
    choices: ["DNSサーバー", "192.168.10.1のルーター", "192.168.30.80へLAN内で直接渡す", "自分自身の192.168.10.20"],
    answerIndex: 1,
    explanation: "ネットワーク部が異なり、他に該当する具体的な経路もないため、デフォルトゲートウェイへ渡す。次に渡す相手と、IPパケットの最終宛先を分けて考える。",
    stumble: "外へ送るとき、最終宛先のIPもゲートウェイのIPに置き換えると思う。",
  },
  {
    id: "address-4", area: "address",
    prompt: "PCを教室のLANにつなぐと、IPアドレス、サブネットマスク、デフォルトゲートウェイ、DNSサーバーが自動設定された。この設定情報を配る仕組みはどれか。",
    choices: ["HTTP", "DNS", "TLS", "DHCP"],
    answerIndex: 3,
    explanation: "DHCPはIPアドレスなどの設定を配る。DNSは名前に対応する情報を調べる。設定を受け取れたことだけでは、すべての接続先への通信成功までは確認できない。",
    stumble: "DNSがIPアドレスを調べることと、端末へIPアドレスを割り当てることを混同する。",
  },
  {
    id: "address-5", area: "address",
    prompt: "互いにつながっていない二つの学校のLANで、それぞれPCに192.168.10.20を設定していた。この事実だけから正しくいえることはどれか。",
    choices: ["世界中で重複しているため、両校とも通信できない", "同じ番号なので、インターネットから同じPCに届く", "別々の私設ネットワークでは同じプライベートアドレスを使える", "一方の学校だけがIPv6を使っている"],
    answerIndex: 2,
    explanation: "プライベートIPv4アドレスは別々の私設ネットワークで再利用できる。両ネットワークをそのまま接続する場合は、重複の解消などの設計が必要になる。",
    stumble: "『IPアドレスは住所』という説明を、すべてのIPアドレスが世界で一意という意味に広げる。",
  },
  {
    id: "rate-1", area: "rate",
    prompt: "20 MBのファイルを、実効速度10 Mbpsで転送する。1 MB＝10⁶ byte、1 Mbps＝10⁶ bit/sとし、追加の待ち時間は無視する。何秒かかるか。",
    choices: ["2秒", "16秒", "20秒", "160秒"],
    answerIndex: 1,
    explanation: "20 MB×8＝160 Mbit。160 Mbit÷10 Mbit/s＝16秒。byteとbitをそろえてから割る。",
    stumble: "MBとMbpsのMだけをそろえ、byteからbitへの8倍を忘れる。",
  },
  {
    id: "rate-2", area: "rate",
    prompt: "公称100 Mbpsの回線で、ファイル本体の実効速度を公称値の80％とする。40 MBの転送時間は何秒か。1 MB＝10⁶ byte、追加の待ち時間は無視する。",
    choices: ["0.5秒", "3.2秒", "32秒", "4秒"],
    answerIndex: 3,
    explanation: "実効速度は100×0.8＝80 Mbps。40×8＝320 Mbitなので、320÷80＝4秒。効率は速度に掛ける。",
    stumble: "効率が下がったのに、所要時間も0.8倍になると計算してしまう。",
  },
  {
    id: "rate-3", area: "rate",
    prompt: "8ビットの10110001に、全体の1の個数を偶数にするパリティビットを右端に一つ付ける。付ける値と理由の組み合わせはどれか。",
    choices: ["0：元の1が4個だから", "1：元の1が4個だから", "0：最後のビットが1だから", "1：8ビットで表しているから"],
    answerIndex: 0,
    explanation: "元のデータに1は4個ある。既に偶数なので0を付ける。偶数パリティは、パリティビットを含む全体の1の個数で調べる。",
    stumble: "値の大きさや末尾の数字を見てしまい、1の個数を数えない。",
  },
  {
    id: "rate-4", area: "rate",
    prompt: "偶数パリティを付けて送ったところ、異なる2ビットが反転した。受信側が1の個数の偶奇だけを検査するとどうなるか。",
    choices: ["必ず誤りを検出し、位置も分かる", "必ず誤りを検出するが位置は分からない", "偶奇が変わらないため、この検査では見逃す", "元データを必ず訂正できる"],
    answerIndex: 2,
    explanation: "2ビットの反転では1の個数の偶奇が変わらない。単純なパリティで検出できる誤りには限界があり、検査に通ったことは無条件の正しさの保証ではない。",
    stumble: "パリティが一致したことを、誤りが一切なかった証拠として扱う。",
  },
  {
    id: "rate-5", area: "rate",
    prompt: "0を000、1を111として送る。各3ビットで反転は高々1ビットとする。受信した101 001から復元する元の2ビットはどれか。",
    choices: ["00", "10", "01", "11"],
    answerIndex: 1,
    explanation: "101は1が多数なので1、001は0が多数なので0と復元する。『各3ビットで反転は高々1ビット』という条件が必要。2ビット以上反転すると誤って訂正する場合がある。",
    stumble: "反転してよいビット数の条件を外し、多数決ならいつでも元に戻せると考える。",
  },
  // ── 第5回 ルーティングプロトコル ──────────────────────────
  {
    id: "routing-1", area: "routing",
    prompt: "ルーターが、既にある経路表を参照して、受け取ったパケットの送り先を決めた。この処理はどれか。",
    choices: ["転送", "経路情報の交換", "経路表の更新", "IPアドレスの割り当て"],
    answerIndex: 0,
    explanation: "経路表を使って次の送り先を決めるのが転送。経路を選び、表を作成・更新するのが経路制御。",
    stumble: "どちらも「ルーティング」と呼んでしまい、表を使う側と作る側が混ざる。",
  },
  {
    id: "routing-2", area: "routing",
    prompt: "距離ベクトル型の経路制御を体験する。管理者が経路を一行ずつ設定する代わりに、ルーター同士は何をするか。",
    choices: ["届いたパケットの宛先を自分のIPに変える", "隣のルーターと到達先・距離の情報を交換する", "すべてのWebページの中身を交換する", "利用者のポート番号をすべて同じにする"],
    answerIndex: 1,
    explanation: "隣から受け取った到達先と距離の情報を基に、自分の経路表を更新する。これは動的経路制御の一方式であり、すべての方式が同じ手順を使うわけではない。",
    stumble: "「自動でつながる」と考え、情報交換していることに気づかない。",
  },
  {
    id: "routing-3", area: "routing",
    prompt: "ホップ数が少ない経路について、正しいのはどれか。",
    choices: ["必ず速い", "必ず安全", "速いとは限らない", "必ず安定している"],
    answerIndex: 2,
    explanation: "ホップ数は選ぶ基準の一つにすぎず、速さと同じではない。",
    stumble: "「少ない＝速い」と直結させ、回線の太さや混雑を考えない。",
  },
  {
    id: "routing-4", area: "routing",
    prompt: "経路情報を交換しているネットワークで、回線が一本切れた。経路表の更新について適切な説明はどれか。",
    choices: ["全機器が同時に切り替わる", "順に伝わり、全体が知るまで時間がかかる", "更新されない", "管理者が全台書き直す"],
    answerIndex: 1,
    explanation: "変化の検出や情報交換には時間がかかる。一台の経路表が更新されても、他の機器の更新まで済んだとは限らない。安定した状態に落ち着くことを収束という。",
    stumble: "一瞬で全体に反映されると思い、切り替え中の不安定さを説明できない。",
  },
  {
    id: "routing-5", area: "routing",
    prompt: "NATやソースルーティングを使わない通常のIP転送で、ルーターがパケットを次へ渡す。宛先IPアドレスはどうなるか。",
    choices: ["次のルーターのIPに書き換わる", "書き換わらない", "削除される", "ポート番号に変わる"],
    answerIndex: 1,
    explanation: "宛先IPは最終宛先のまま。ルーターは「今は誰へ渡すか」だけを選ぶ。",
    stumble: "次ホップと最終宛先を同じものと考え、宛先が毎回変わると思う。",
  },

  // ── 第6回 パケット通信と通信品質 ──────────────────────────
  {
    id: "packet-1", area: "packet",
    prompt: "送信後、待ち時間内に確認応答（ACK）が戻らなかった。この記録だけから判断できることはどれか。",
    choices: ["データは相手に届いていない", "データやACKの未到着・遅れなどを区別できない", "データは届き、ACKだけが失われた", "相手が受信を拒否した"],
    answerIndex: 1,
    explanation: "データが届かない、ACKが戻らない、処理や通信が遅れているなど複数の可能性がある。返事がないという結果だけでは原因を一つに絞れない。",
    stumble: "「返事がない＝届いていない」と断定し、往路だけを疑う。",
  },
  {
    id: "packet-2", area: "packet",
    prompt: "1、2、3の順に送ったデータ片が、3、1、2の順で全て届いた。付けた番号を使ってできることはどれか。",
    choices: ["欠けた内容を補える", "順番が入れ替わっても戻せる", "通信速度が上がる", "暗号化できる"],
    answerIndex: 1,
    explanation: "番号があるので順序は戻せる。ただし欠けた番号は分かっても内容は補えない。",
    stumble: "番号があれば中身も復元できると思ってしまう。",
  },
  {
    id: "packet-3", area: "packet",
    prompt: "提出用ファイルを元と同じ内容で渡したい。多少待てる場合、途切れにくいリアルタイム通話より優先すべき性質はどれか。",
    choices: ["古いデータを捨てて遅れを減らすこと", "欠けた部分を取り直し、全体をそろえること", "内容が欠けても再送をしないこと", "通信時間を常に一定にすること"],
    answerIndex: 1,
    explanation: "この条件のファイル転送では、内容の欠落を許さない。一方、リアルタイム通話では、遅れた音声を待つより会話を続ける判断もある。どちらにも安全性などの要件は別に必要になる。",
    stumble: "通信品質を「速さ」一本で考え、用途による違いを説明できない。",
  },
  {
    id: "packet-4", area: "packet",
    prompt: "複数の人が同じ回線を利用する。データをパケットに分けることで可能になるのはどれか。",
    choices: ["別の通信のパケットと交互に回線を使うこと", "混雑しても待ち時間をゼロにすること", "宛先を付けずに相手へ届けること", "分割するだけで盗み見を防ぐこと"],
    answerIndex: 0,
    explanation: "通信ごとに回線を占有するのではなく、パケット単位で回線を共用できる。ただし、混雑による待ち時間や廃棄がなくなるわけではない。",
    stumble: "分割の目的を「速くするため」とだけ覚えている。",
  },
  {
    id: "packet-5", area: "packet",
    prompt: "送信アプリに『送信処理を実行』と記録されたが、受信側の記録はまだ見ていない。次に確かめるべきことはどれか。",
    choices: ["相手の電源が落ちたと決めて再起動する", "経路が切れたと決めて配線を変える", "受信側の記録と応答を確認する", "相手が拒否したと決めて権限を変える"],
    answerIndex: 2,
    explanation: "送信側から見えることだけで、相手側の状態を断定しない。",
    stumble: "自分の画面に出た結果から、相手側で起きたことまで決めつける。",
  },

  // ── 第7回 Webページが表示されるまで ──────────────────────
  {
    id: "web-1", area: "web",
    prompt: "Webページが表示されるまでを三つの仕事に分けると、DNSが担うのはどれか。",
    choices: ["名前を調べる", "目的地へ渡す", "ページを要求する", "画面に描く"],
    answerIndex: 0,
    explanation: "①名前を調べる（DNS）②目的地へ渡す（IP）③ページを要求する（HTTP）。",
    stumble: "DNSが「ページを取ってくる」と思い、IPやHTTPの仕事と混ざる。",
  },
  {
    id: "web-2", area: "web",
    prompt: "あるホスト名のIPv4アドレスを知るため、DNSでAレコードを問い合わせた。該当するAレコードに含まれるのはどれか。",
    choices: ["Webページ本体", "IPアドレス", "証明書", "経路表"],
    answerIndex: 1,
    explanation: "AレコードにはIPv4アドレスが含まれる。DNSにはAAAA、MX、TXTなど他の種類のレコードもあるので、『DNSはIPアドレスだけを返す』とはいえない。",
    stumble: "「DNSにアクセスするとページが出る」と誤解する。",
  },
  {
    id: "web-3", area: "web",
    prompt: "pingが返らないとき、正しい読み取りはどれか。",
    choices: ["相手の電源が落ちている", "電源が落ちているとは限らない", "回線が切れている", "DNSが止まっている"],
    answerIndex: 1,
    explanation: "pingが返らない ≠ 電源が落ちている。応答を止めている場合もある。",
    stumble: "一つのコマンドの結果だけで、原因を一つに決めてしまう。",
  },
  {
    id: "web-4", area: "web",
    prompt: "TCP上でHTTP/1.1を使ってWebページを取得する。TCPとHTTPの役割の分け方として正しいのはどれか。",
    choices: ["TCPは要求の形を決め、HTTPはデータをそろえる", "TCPはデータをそろえ、HTTPは要求と応答の形を決める", "どちらも同じ仕事", "TCPは暗号化する"],
    answerIndex: 1,
    explanation: "TCPはアプリに順序のそろったバイト列を渡す。HTTPは要求と応答の意味や形式を定める。なお、HTTP/3はTCPではなくQUICを使う。",
    stumble: "両方まとめて「通信の決まり」とし、役割を分けて言えない。",
  },
  {
    id: "web-5", area: "web",
    prompt: "nslookupでホスト名を調べ、対応するIPv4アドレスが返った。この結果で確認できたのはどれか。",
    choices: ["Webページが表示できる", "名前からIPアドレスが分かった", "経路がつながっている", "サーバーが動いている"],
    answerIndex: 1,
    explanation: "一つの成功で、全部は分からない。分かったのは名前解決だけ。",
    stumble: "一つの工程の成功を、通信全体の成功と取り違える。",
  },

  // ── 第8回 Webサービスの処理・保存・共有 ──────────────────
  {
    id: "storage-1", area: "storage",
    prompt: "入力値を次のいずれか一か所だけに保存した。他への保存や復元処理がないとき、ページの再読み込みで入力値を失うのはどれか。",
    choices: ["メモリのみ", "端末に保存（localStorage）", "サーバーに保存", "どれも消えない"],
    answerIndex: 0,
    explanation: "メモリのみは再読み込みで消える。",
    stumble: "画面に出ている＝どこかに残っている、と考える。",
  },
  {
    id: "storage-2", area: "storage",
    prompt: "ブラウザのJavaScriptで、入力した文字を画面に表示した。保存処理や送信処理は書いていない。この時点でいえることはどれか。",
    choices: ["サーバーに保存された", "他の人にも見えている", "そのページの表示が変わった", "他の端末への送信が成功した"],
    answerIndex: 2,
    explanation: "画面で動いた ≠ サーバーに保存された。まず区別するのはブラウザ内処理か通信か。",
    stumble: "画面が変わったことを、保存や送信の証拠だと思う。",
  },
  {
    id: "storage-3", area: "storage",
    prompt: "通常のブラウザでlocalStorageに保存した。同期・送信処理を加えていないとき、正しい説明はどれか。",
    choices: ["同じURLなら別の端末にも自動で現れる", "同じブラウザ環境・同じオリジンのページから使える", "同じ端末なら別のブラウザにも自動で現れる", "ページを再読み込みするたびに消える"],
    answerIndex: 1,
    explanation: "保存領域はブラウザのプロファイルやオリジン（方式・ホスト・ポート）で分かれる。別の端末と自動共有はされない。設定や削除操作によって消えることもある。",
    stumble: "「保存した」＝「どこからでも見られる」と考える。",
  },
  {
    id: "storage-4", area: "storage",
    prompt: "回答データをサーバーに保存できた。『本人と講師だけが読める』ようにするには、さらに何が必要か。",
    choices: ["サーバー保存なら全員に見えるので何もしない", "読み出す相手を確認し、権限を検査する処理", "回答の文字色を変える処理", "本人の画面からリンクを消すだけの処理"],
    answerIndex: 1,
    explanation: "保存と公開は別の処理。画面で隠すだけでなく、データを返す側でも、誰にどの情報を渡してよいかを確認する。",
    stumble: "保存と公開を同じことだと思い、公開範囲の設計を考えない。",
  },
  {
    id: "storage-5", area: "storage",
    prompt: "GitHub Pages上のクイズは各自のlocalStorageに点数を保存するだけで、端末間の送信処理はない。講師が全員分を自動集計するために追加する設計はどれか。",
    choices: ["同じURLを配り直すだけにする", "localStorageのキー名だけ全員でそろえる", "回答を受け取って保存・集計するAPIなどを用意する", "HTMLのタイトルを全員同じにする"],
    answerIndex: 2,
    explanation: "GitHub Pagesは静的なファイルを配信する。ブラウザ内の動的な処理はできるが、この構成で自動集計するには回答を集める仕組みが別に必要。データ共有の方式はサーバー保存だけに限られない。",
    stumble: "保存先の違いを「消えるか消えないか」だけで覚えている。",
  },

  // ── 第9回 通信のプロトコルと階層 ─────────────────────────
  {
    id: "protocol-1", area: "protocol",
    prompt: "Webブラウザが『このページを取得したい』と要求し、サーバーが状態コードと内容を返す。この要求・応答を定めるHTTPは四層モデルのどこで扱うか。",
    choices: ["アプリケーション層", "トランスポート層", "インターネット層", "ネットワークインターフェース層"],
    answerIndex: 0,
    explanation: "HTTPはアプリケーション間の要求・応答を扱う。下位の層には、データの届け方や隣接する機器間の通信など、別の役割がある。",
    stumble: "層の名前は言えても、代表例と対応づけられない。",
  },
  {
    id: "protocol-2", area: "protocol",
    prompt: "アプリ自身が順序の調整や再送を実装していない。TCPとUDPが提供する機能の違いはどれか。",
    choices: ["TCPだけが必ず暗号化する", "TCPは順序と再送を扱い、UDP自体はそれらを提供しない", "UDPはTCPより必ず早く到着する", "TCPはファイル全体がそろうまでアプリへ一切渡さない"],
    answerIndex: 1,
    explanation: "TCPは順序のそろったバイト列を渡す。UDP自体には順序保証や再送の仕組みがなく、必要ならアプリなどが補う。TCPでもファイル全体がそろうまで待つわけではない。",
    stumble: "「UDPは不完全」と価値づけし、用途で選ぶものだと説明できない。",
  },
  {
    id: "protocol-3", area: "protocol",
    prompt: "同じサーバー上の複数のTCPサービスを区別して接続したい。宛先として指定する組み合わせはどれか。",
    choices: ["IPアドレスのみ", "ポート番号のみ", "IPアドレス＋ポート番号", "ドメイン名のみ"],
    answerIndex: 2,
    explanation: "TCPの接続先は、宛先IPアドレスと宛先ポート番号で指定する。TCPとUDPのポート番号の空間は別なので、番号だけで通信方式まで決まるわけではない。",
    stumble: "IPアドレスだけで宛先が決まると思い、同じ機器の複数サービスを説明できない。",
  },
  {
    id: "protocol-4", area: "protocol",
    prompt: "HTTP/1.1をTLSで保護し、TCPを使って通信する。上位から下位への組み合わせはどれか。",
    choices: ["TLS → HTTP → TCP", "HTTP → TLS → TCP", "HTTP → TCP → TLS", "TLS → TCP（HTTPは使わない）"],
    answerIndex: 1,
    explanation: "この構成ではHTTPのやり取りをTLSで保護し、TCPで運ぶ。古いSSLを現在使うべき方式として扱わない。HTTP/3の構成はこの問題の対象外。",
    stumble: "HTTPSをHTTPと無関係な別物だと考える。",
  },
  {
    id: "protocol-5", area: "protocol",
    prompt: "PCの接続をWi-Fiから有線LANに変えても、同じHTTPのWebアプリを使えた。階層化の利点として適切なのはどれか。",
    choices: ["層の間の約束を保てば、通信媒体の変更を上位の処理から分離できる", "下位の方式を変えても通信品質は必ず同じになる", "有線LANではIPやTCPを使わなくなる", "階層化すると各層の確認が不要になる"],
    answerIndex: 0,
    explanation: "役割を分け、層の間の約束をそろえると、一部の方式の変更が他の層へ及ぼす影響を抑えられる。速度や遅延などまで同じになるわけではない。",
    stumble: "層を厳密な区分だと思い込み、例外に出会うと混乱する。",
  },

  // ── 第10回 電子署名と認証 ───────────────────────────────
  {
    id: "auth-1", area: "auth",
    prompt: "配布ファイルに電子署名を付ける。署名者が署名の生成に使い、他人に渡してはいけない鍵はどれか。",
    choices: ["公開鍵", "秘密鍵", "共通鍵", "証明書"],
    answerIndex: 1,
    explanation: "署名者は秘密鍵で署名を生成し、受け手は対応する公開鍵で検証する。署名だけではファイルの内容は秘密にならない。",
    stumble: "「公開鍵暗号」の語から、すべて公開鍵で行うと思う。",
  },
  {
    id: "auth-2", area: "auth",
    prompt: "生徒は自分のアカウントでログインできるが、成績の書き換えは許可されない。この説明として正しいのはどれか。",
    choices: ["本人の確認と、操作を許可する判断は別である", "ログインできれば全ての操作を許可すべきである", "成績を変更できないのは暗号化に失敗したからである", "操作できない人は認証できていない"],
    answerIndex: 0,
    explanation: "認証は誰であるかの確認。権限は何をしてよいかの範囲。",
    stumble: "ログインできた＝何でもできる、と考えて権限と区別しない。",
  },
  {
    id: "auth-3", area: "auth",
    prompt: "ブラウザがWebサイトの有効なドメイン認証型（DV）証明書を検証した。その証明書で確認する対応はどれか。",
    choices: ["公開鍵と、商品説明の正しさ", "公開鍵と、証明書に記載されたドメイン名", "公開鍵と、経営者の人柄", "公開鍵と、通信速度の保証"],
    answerIndex: 1,
    explanation: "DV証明書はドメイン名と公開鍵の対応を示す。利用時には署名、有効期間、接続先の名前などを検証する。運営者の誠実さや掲載内容の正しさを保証するものではない。",
    stumble: "鍵マークが付いていれば安全なサイトだと判断する。",
  },
  {
    id: "auth-4", area: "auth",
    prompt: "接続先を正しく検証し、適切に設定されたTLSで通信する。主に保護する対象はどれか。",
    choices: ["通信中のデータの秘密と、改ざんされていないこと", "サーバーに保存済みの全データ", "運営者が行う商取引の誠実さ", "ログイン利用者に与える編集権限"],
    answerIndex: 0,
    explanation: "TLSは通信中のデータの機密性・完全性などを保護する。端末の感染、保存後のデータの扱い、内容の正しさ、利用者の権限まで一括して保証するものではない。",
    stumble: "HTTPSなら詐欺サイトではない、と思ってしまう。",
  },
  {
    id: "auth-5", area: "auth",
    prompt: "証明書の警告がなく、正しく検証されたHTTPS接続でサイトを開いた。それでも別に確かめる必要があるのはどれか。",
    choices: ["通信が暗号化されている", "接続先が証明書の持ち主である", "掲載されている内容が正しい", "通信路が保護されている"],
    answerIndex: 2,
    explanation: "HTTPSで通信が保護されていても、掲載内容の正しさや運営者の誠実さは別に確かめる必要がある。証明書の種類によって確認される主体情報の範囲も異なる。",
    stumble: "暗号化と内容の信頼性を同じものとして扱う。",
  },
];

const REFERENCE = {
  router: "https://www.rfc-editor.org/rfc/rfc1812.html",
  tcp: "https://www.rfc-editor.org/rfc/rfc9293.html",
  udp: "https://www.rfc-editor.org/info/rfc768/",
  dns: "https://www.rfc-editor.org/info/rfc1035/",
  http: "https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Overview",
  storage: "https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage",
  pages: "https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages",
  signature: "https://csrc.nist.gov/pubs/fips/186-5/final",
} as const;

// 非公開の授業資料のパスや名簿を公開アプリに埋め込まない。
// 詳細な範囲対応と過去の授業ページ番号は、教員用の調査資料で管理する。
const QUESTION_EVIDENCE: Partial<Record<string, { sources: string[]; knowledgeIds: string[] }>> = {
  "lan-1": {
    sources: ["https://www.mext.go.jp/content/20200722-mxt_jogai02-100013300_006.pdf#page=4"],
    knowledgeIds: ["foundation-01", "foundation-02"],
  },
  "lan-2": {
    sources: [REFERENCE.router, "https://www.mext.go.jp/content/20200722-mxt_jogai02-100013300_006.pdf#page=4"],
    knowledgeIds: ["foundation-02", "routing-01"],
  },
  "lan-3": {
    sources: ["https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960/software/release/15-0_1_se/configuration/guide/scg2960/swadmin.html"],
    knowledgeIds: ["foundation-02", "foundation-03"],
  },
  "lan-4": {
    sources: ["https://business.ntt-east.co.jp/column/service/flets-hikari/hikari_onu.html"],
    knowledgeIds: ["foundation-10", "foundation-02"],
  },
  "lan-5": {
    sources: ["https://www.mext.go.jp/content/20250630-mxt_jogai01-000035663_001.pdf#page=23", "https://www.mext.go.jp/content/20250630-mxt_jogai01-000035663_001.pdf#page=25"],
    knowledgeIds: ["foundation-11", "packet-09"],
  },
  "address-1": {
    sources: ["https://www.rfc-editor.org/rfc/rfc8200.html#section-1"],
    knowledgeIds: ["foundation-04"],
  },
  "address-2": {
    sources: ["https://www.rfc-editor.org/rfc/rfc1812.html#section-2.2.5.2"],
    knowledgeIds: ["foundation-05"],
  },
  "address-3": {
    sources: ["https://www.rfc-editor.org/rfc/rfc1812.html#section-5.2.4.2", "https://www.rfc-editor.org/rfc/rfc1812.html#section-5.2.4.3"],
    knowledgeIds: ["foundation-06", "routing-04"],
  },
  "address-4": {
    sources: ["https://www.rfc-editor.org/rfc/rfc2131.html#section-1", "https://www.rfc-editor.org/rfc/rfc1034.html"],
    knowledgeIds: ["foundation-07", "web-01"],
  },
  "address-5": {
    sources: ["https://www.rfc-editor.org/rfc/rfc1918.html#section-3", "https://www.rfc-editor.org/rfc/rfc1918.html#section-4"],
    knowledgeIds: ["foundation-09"],
  },
  "rate-1": {
    sources: ["https://www.ipa.go.jp/shiken/syllabus/omgdg50000005kq5-att/syllabus_ap_ver7_2.pdf#page=47"],
    knowledgeIds: ["packet-08"],
  },
  "rate-2": {
    sources: ["https://www.ipa.go.jp/shiken/syllabus/omgdg50000005kq5-att/syllabus_ap_ver7_2.pdf#page=47", "https://www.rfc-editor.org/rfc/rfc1633.html#section-3.2"],
    knowledgeIds: ["packet-08", "packet-03"],
  },
  "rate-3": {
    sources: ["https://www.u-kochi.ac.jp/~kazama/UOKLMS/IT/i8.html"],
    knowledgeIds: ["packet-10"],
  },
  "rate-4": {
    sources: ["https://www.u-kochi.ac.jp/~kazama/UOKLMS/IT/i8.html", "https://pweb.cc.sophia.ac.jp/tsunogai/kougi/10/ousuu1_lec0611.pdf#page=8"],
    knowledgeIds: ["packet-10", "packet-11"],
  },
  "rate-5": {
    sources: ["https://pweb.cc.sophia.ac.jp/tsunogai/kougi/10/ousuu1_lec0611.pdf#page=7"],
    knowledgeIds: ["packet-12", "packet-11"],
  },
  "routing-1": {
    sources: ["https://www.rfc-editor.org/rfc/rfc1812.html#section-5.2.4.3", "https://www.rfc-editor.org/rfc/rfc2453.html#section-3.1"],
    knowledgeIds: ["routing-01", "routing-02", "routing-03"],
  },
  "routing-2": {
    sources: ["https://www.rfc-editor.org/rfc/rfc1812.html#section-7.4", "https://www.rfc-editor.org/rfc/rfc2453.html#section-3.4.1"],
    knowledgeIds: ["routing-05", "routing-06"],
  },
  "routing-3": {
    sources: ["https://www.rfc-editor.org/rfc/rfc2453.html#section-3.2"],
    knowledgeIds: ["routing-07", "packet-08"],
  },
  "routing-4": {
    sources: ["https://www.rfc-editor.org/rfc/rfc2453.html#section-3.4.2", "https://www.rfc-editor.org/rfc/rfc1812.html#section-5.3.1"],
    knowledgeIds: ["routing-08", "routing-09"],
  },
  "routing-5": {
    sources: ["https://www.rfc-editor.org/rfc/rfc1812.html#section-5.2.4.3", "https://www.rfc-editor.org/rfc/rfc3022.html#section-2"],
    knowledgeIds: ["routing-04", "foundation-03", "foundation-06"],
  },
  "packet-1": {
    sources: ["https://www.rfc-editor.org/rfc/rfc9293.html#section-3.8.1", "https://www.rfc-editor.org/rfc/rfc791.html#section-1.2"],
    knowledgeIds: ["packet-05", "packet-06", "packet-09"],
  },
  "packet-2": {
    sources: ["https://www.rfc-editor.org/rfc/rfc9293.html#section-2.2", "https://www.rfc-editor.org/rfc/rfc9293.html#section-3.4"],
    knowledgeIds: ["packet-04", "packet-07"],
  },
  "packet-3": {
    sources: ["https://www.rfc-editor.org/rfc/rfc1633.html#section-3.1", REFERENCE.tcp, "https://www.rfc-editor.org/rfc/rfc768.html"],
    knowledgeIds: ["packet-08", "protocol-05", "protocol-06"],
  },
  "packet-4": {
    sources: ["https://www.rfc-editor.org/rfc/rfc1633.html#section-2.2", "https://www.rfc-editor.org/rfc/rfc1633.html#section-3.2", "https://www.ipa.go.jp/shiken/syllabus/omgdg50000005kpe-att/syllabus_fe_ver9_2.pdf#page=38"],
    knowledgeIds: ["packet-01", "packet-02", "packet-03"],
  },
  "packet-5": {
    sources: ["https://www.rfc-editor.org/rfc/rfc9293.html#section-3.8.1", "https://www.mext.go.jp/content/20200722-mxt_jogai02-100013300_006.pdf#page=12"],
    knowledgeIds: ["packet-09", "packet-05"],
  },
  "web-1": {
    sources: ["https://www.rfc-editor.org/rfc/rfc1034.html", "https://www.rfc-editor.org/rfc/rfc9110.html#section-3.3"],
    knowledgeIds: ["web-01", "web-04", "protocol-04"],
  },
  "web-2": {
    sources: ["https://www.rfc-editor.org/rfc/rfc1034.html#section-3.6", "https://www.rfc-editor.org/rfc/rfc1034.html#section-5.1"],
    knowledgeIds: ["web-01", "web-03"],
  },
  "web-3": {
    sources: ["https://www.rfc-editor.org/rfc/rfc1812.html#section-4.3.3.6", "https://www.mext.go.jp/content/20200722-mxt_jogai02-100013300_006.pdf#page=12"],
    knowledgeIds: ["web-08", "packet-09"],
  },
  "web-4": {
    sources: ["https://www.rfc-editor.org/rfc/rfc9110.html#section-3.3", "https://www.rfc-editor.org/rfc/rfc9114.html#section-1", REFERENCE.tcp],
    knowledgeIds: ["web-04", "protocol-05", "protocol-09"],
  },
  "web-5": {
    sources: ["https://www.rfc-editor.org/rfc/rfc1034.html#section-5.2", "https://www.mext.go.jp/content/20200722-mxt_jogai02-100013300_006.pdf#page=12"],
    knowledgeIds: ["web-09", "web-01", "web-08"],
  },
  "storage-1": {
    sources: ["https://html.spec.whatwg.org/multipage/webstorage.html"],
    knowledgeIds: ["storage-01", "storage-02"],
  },
  "storage-2": {
    sources: ["https://html.spec.whatwg.org/multipage/introduction.html", "https://www.mext.go.jp/content/20200609-mxt_jogai01-000007843_005.pdf#page=7"],
    knowledgeIds: ["web-06", "storage-01", "storage-04"],
  },
  "storage-3": {
    sources: ["https://html.spec.whatwg.org/multipage/webstorage.html"],
    knowledgeIds: ["storage-02", "storage-03"],
  },
  "storage-4": {
    sources: ["https://www.mext.go.jp/content/20200609-mxt_jogai01-000007843_005.pdf#page=15", "https://www.mext.go.jp/content/20200609-mxt_jogai01-000007843_005.pdf#page=16"],
    knowledgeIds: ["storage-04", "storage-05", "auth-07"],
  },
  "storage-5": {
    sources: [REFERENCE.pages, "https://html.spec.whatwg.org/multipage/webstorage.html", "https://www.mext.go.jp/content/20200609-mxt_jogai01-000007843_005.pdf#page=16"],
    knowledgeIds: ["storage-05", "storage-09", "auth-07"],
  },
  "protocol-1": {
    sources: ["https://www.mext.go.jp/content/20200722-mxt_jogai02-100013300_006.pdf#page=5", "https://www.rfc-editor.org/rfc/rfc791.html#section-2.1"],
    knowledgeIds: ["protocol-01", "protocol-02", "protocol-03"],
  },
  "protocol-2": {
    sources: ["https://www.rfc-editor.org/rfc/rfc9293.html#section-2.2", "https://www.rfc-editor.org/rfc/rfc768.html"],
    knowledgeIds: ["protocol-05", "protocol-06", "packet-04"],
  },
  "protocol-3": {
    sources: ["https://www.rfc-editor.org/rfc/rfc9293.html#section-3.1", "https://www.rfc-editor.org/rfc/rfc768.html"],
    knowledgeIds: ["protocol-07", "protocol-04", "foundation-03"],
  },
  "protocol-4": {
    sources: ["https://www.rfc-editor.org/rfc/rfc8446.html#section-1", "https://www.rfc-editor.org/rfc/rfc7568.html#section-3"],
    knowledgeIds: ["protocol-08", "auth-05"],
  },
  "protocol-5": {
    sources: ["https://www.mext.go.jp/content/20200722-mxt_jogai02-100013300_006.pdf#page=5", "https://www.rfc-editor.org/rfc/rfc9114.html#section-1"],
    knowledgeIds: ["protocol-09", "protocol-02"],
  },
  "auth-1": {
    sources: ["https://www.mext.go.jp/content/20200609-mxt_jogai01-000007843_005.pdf#page=13"],
    knowledgeIds: ["auth-02", "auth-03", "auth-09"],
  },
  "auth-2": {
    sources: ["https://www.mext.go.jp/content/20200609-mxt_jogai01-000007843_005.pdf#page=15", "https://www.mext.go.jp/content/20200609-mxt_jogai01-000007843_005.pdf#page=16"],
    knowledgeIds: ["auth-06", "auth-07"],
  },
  "auth-3": {
    sources: ["https://www.rfc-editor.org/rfc/rfc9525.html", "https://www.rfc-editor.org/rfc/rfc8446.html#section-4.4.2"],
    knowledgeIds: ["auth-04", "auth-05"],
  },
  "auth-4": {
    sources: ["https://www.rfc-editor.org/rfc/rfc8446.html#section-1", "https://www.mext.go.jp/content/20200609-mxt_jogai01-000007843_005.pdf#page=16"],
    knowledgeIds: ["auth-01", "auth-05", "auth-07"],
  },
  "auth-5": {
    sources: ["https://www.rfc-editor.org/rfc/rfc8446.html#section-1", "https://www.rfc-editor.org/rfc/rfc9525.html"],
    knowledgeIds: ["auth-04", "auth-05"],
  },
};

export const QUIZ_QUESTIONS: QuizQuestion[] = QUESTION_ITEMS.map((question) => ({
  ...question,
  ...QUESTION_EVIDENCE[question.id],
}));

export function questionsForArea(area: QuizAreaId): QuizQuestion[] {
  return QUIZ_QUESTIONS.filter((q) => q.area === area);
}

export function findQuestion(id: string): QuizQuestion | undefined {
  return QUIZ_QUESTIONS.find((q) => q.id === id);
}

// ───────────────────────────────────────────────────────────
// スコア集計
//
// 1つの部屋にクラス全員が入り、入室時に自分の班を選ぶ。
// 個人スコアはその人の回答、班スコアは同じ班の回答をまとめたもの。
// ───────────────────────────────────────────────────────────

/** 班番号。0 は「班なし（見学・未選択）」 */
export type GroupNumber = number;

export const MIN_GROUP_NUMBER = 1;
/** SQLiteの整数とJSON/JavaScript間で丸めずに保持できる上限 */
export const MAX_GROUP_NUMBER = Number.MAX_SAFE_INTEGER;
export const NO_GROUP: GroupNumber = 0;

export function isValidGroupNumber(value: unknown): value is GroupNumber {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    (value === NO_GROUP || (value >= MIN_GROUP_NUMBER && value <= MAX_GROUP_NUMBER))
  );
}

export function groupLabel(group: GroupNumber): string {
  return group === NO_GROUP ? "班なし" : `${group}班`;
}

export type QuizStatus = "idle" | "running" | "finished";

export interface QuizAnswer {
  participantId: string;
  /** 回答時点の班。あとで班を変えても記録は動かさない */
  group: GroupNumber;
  questionId: string;
  choiceIndex: number;
  correct: boolean;
  answeredAt: string;
}

export interface QuizAreaScore {
  area: QuizAreaId;
  answered: number;
  correct: number;
}

export interface QuizParticipantScore {
  participantId: string;
  displayName: string;
  group: GroupNumber;
  answered: number;
  correct: number;
  byArea: QuizAreaScore[];
}

export interface QuizGroupScore {
  group: GroupNumber;
  /** 1問でも答えた人数 */
  participants: number;
  answered: number;
  correct: number;
  byArea: QuizAreaScore[];
  /** 正答率が低い順の領域。振り返りで「どこへ戻すか」に使う */
  weakestAreas: QuizAreaId[];
  /** 班の中で正誤が割れた設問。話し合いの材料になる */
  splitQuestionIds: string[];
}

export interface QuizState {
  status: QuizStatus;
  startedAt: string | null;
  finishedAt: string | null;
  questionIds: string[];
  /** 今回の開始時の部屋version。リセット前の遅延回答を受け付けない */
  startedVersion: number | null;
}

export const TOTAL_QUIZ_QUESTIONS = QUIZ_QUESTIONS.length;

export function defaultQuizState(): QuizState {
  return {
    status: "idle",
    startedAt: null,
    finishedAt: null,
    questionIds: QUIZ_QUESTIONS.map((q) => q.id),
    startedVersion: null,
  };
}

function emptyAreaScores(): QuizAreaScore[] {
  return QUIZ_AREAS.map((a) => ({ area: a.id, answered: 0, correct: 0 }));
}

function accumulate(into: QuizAreaScore[], area: QuizAreaId, correct: boolean): void {
  const slot = into.find((s) => s.area === area);
  if (!slot) return;
  slot.answered += 1;
  if (correct) slot.correct += 1;
}

/** 正答率。1問も答えていなければ null（0% と区別する） */
export function accuracy(score: { answered: number; correct: number }): number | null {
  return score.answered === 0 ? null : score.correct / score.answered;
}

export function participantScore(
  participantId: string,
  displayName: string,
  group: GroupNumber,
  answers: QuizAnswer[],
): QuizParticipantScore {
  const mine = answers.filter((a) => a.participantId === participantId);
  const byArea = emptyAreaScores();
  let correct = 0;
  for (const a of mine) {
    const q = findQuestion(a.questionId);
    if (!q) continue;
    accumulate(byArea, q.area, a.correct);
    if (a.correct) correct += 1;
  }
  return { participantId, displayName, group, answered: mine.length, correct, byArea };
}

/** 指定した班のスコア。answers は部屋全体のものを渡してよい */
export function groupScore(group: GroupNumber, allAnswers: QuizAnswer[]): QuizGroupScore {
  const answers = allAnswers.filter((a) => a.group === group);
  const byArea = emptyAreaScores();
  let correct = 0;
  for (const a of answers) {
    const q = findQuestion(a.questionId);
    if (!q) continue;
    accumulate(byArea, q.area, a.correct);
    if (a.correct) correct += 1;
  }

  const weakestAreas = byArea
    .filter((s) => s.answered > 0)
    .sort((x, y) => {
      const ax = x.correct / x.answered;
      const ay = y.correct / y.answered;
      if (ax !== ay) return ax - ay;
      return y.answered - x.answered;
    })
    .map((s) => s.area);

  const perQuestion = new Map<string, { correct: number; wrong: number }>();
  for (const a of answers) {
    const slot = perQuestion.get(a.questionId) ?? { correct: 0, wrong: 0 };
    if (a.correct) slot.correct += 1;
    else slot.wrong += 1;
    perQuestion.set(a.questionId, slot);
  }
  const splitQuestionIds = [...perQuestion.entries()]
    .filter(([, v]) => v.correct > 0 && v.wrong > 0)
    .sort((x, y) => y[1].wrong - x[1].wrong)
    .map(([id]) => id);

  return {
    group,
    participants: new Set(answers.map((a) => a.participantId)).size,
    answered: answers.length,
    correct,
    byArea,
    weakestAreas,
    splitQuestionIds,
  };
}

/** 回答のある班すべてのスコアを班番号順に返す */
export function allGroupScores(allAnswers: QuizAnswer[]): QuizGroupScore[] {
  const groups = [...new Set(allAnswers.map((a) => a.group))].sort((a, b) => a - b);
  return groups.map((g) => groupScore(g, allAnswers));
}
