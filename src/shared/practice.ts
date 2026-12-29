import { materializeTargetText } from "./learningTarget";
import type { DiagnosticTool, InterfaceConfig, LearningTarget, ProtocolStep, RoomPhase } from "./types";

export type PracticeMilestone = "IPCONFIG" | "ARP" | "PING_GATEWAY" | "NSLOOKUP" | "PING_WEB" | "TRACEROUTE" | "HTTPS";

export const PHASE_PRACTICE_REQUIREMENTS: Partial<Record<RoomPhase, PracticeMilestone[]>> = {
  TOPOLOGY: ["PING_GATEWAY"],
  ADDRESSING: ["IPCONFIG", "PING_GATEWAY"],
  PROTOCOL: ["ARP", "NSLOOKUP", "PING_WEB"],
  DIAGNOSIS: ["TRACEROUTE", "HTTPS"],
};

export type ParsedPracticeCommand =
  | { kind: "CLEAR"; raw: string }
  | { kind: "LOCAL"; raw: string; command: "IPCONFIG" | "ARP"; milestone: PracticeMilestone }
  | { kind: "DIAGNOSTIC"; raw: string; tool: DiagnosticTool; target: string; milestone: PracticeMilestone }
  | { kind: "OUTPUT"; raw: string; success: boolean; lines: string[]; inference?: string };

export interface PracticeTask {
  id: PracticeMilestone;
  command: string;
  label: string;
  purpose: string;
  observation: string;
}

export const PRACTICE_TASKS: PracticeTask[] = [
  { id: "IPCONFIG", command: "ipconfig", label: "PCのネットワーク設定を表示する", purpose: "DNSへの質問とWebサーバへのページ要求を送る前に、PCの住所・同じネットワークの範囲・外部への出口・DNSサーバの設定が正しいか確かめます。", observation: "このPCの住所（IPv4 Address）、範囲（Subnet Mask）、出口（Default Gateway）、DNSサーバ（DNS Servers）の4行を上から確認します。" },
  { id: "ARP", command: "arp -a", label: "PCが覚えた出口の機器番号を表示する", purpose: "PCが最初の渡し先となるルータのMACアドレスを知っているか調べます。", observation: "ルータのIPアドレスとMACアドレスが同じ行に表示されるか確認します。" },
  { id: "PING_GATEWAY", command: "ping 192.168.10.1", label: "PCから最初の出口まで届くか確かめる", purpose: "学習指導要領ページへ向かう道の最初の区間がつながっているか調べます。", observation: "返事があればPCからルータまで、返事がなければその途中に原因があると考えます。" },
  { id: "NSLOOKUP", command: "nslookup www.mext.go.jp", label: "Webサイト名からIPアドレスを調べる", purpose: "PCが文部科学省サイトの通信先住所をDNSサーバから受け取れるか調べます。", observation: "学習モデル上で www.mext.go.jp に対して203.0.113.80が返るか確認します。" },
  { id: "PING_WEB", command: "ping 203.0.113.80", label: "WebサーバのIPアドレスまで届くか確かめる", purpose: "Webサイト名の変換を使わず、Webサーバまでの通信経路だけを調べます。", observation: "IPアドレスでは返事があるかを見て、DNSの問題と通信経路の問題を分けます。" },
  { id: "TRACEROUTE", command: "traceroute 203.0.113.80", label: "通った道から失敗地点を絞る", purpose: "PCからWebサーバまで確認用パケットを送り、途中のどのルータから返事が来るかを調べます。", observation: "最後に返事があった経由地点と、その次に返事がない地点を確認します。" },
  { id: "HTTPS", command: "curl https://www.mext.go.jp/a_menu/shotou/new-cs/1384661.htm", label: "文部科学省サイトからWebの応答が返るか確かめる", purpose: "IPアドレスまで届いた後、暗号化と学習指導要領ページの応答まで正常か調べます。", observation: "学習モデル上で、証明書の確認後にWebサーバから200 OKが返るか確認します。" },
];

export const QUICK_PRACTICE_COMMANDS = PRACTICE_TASKS.map(({ command, label }) => ({ command, label }));

export function practiceTasksForTarget(target: LearningTarget): PracticeTask[] {
  return PRACTICE_TASKS.map((task) => {
    const mapped = {
      ...task,
      command: materializeTargetText(task.command, target),
      label: materializeTargetText(task.label, target),
      purpose: materializeTargetText(task.purpose, target),
      observation: materializeTargetText(task.observation, target),
    };
    if (task.id === "NSLOOKUP") {
      mapped.observation = `部屋作成時の実DNS問い合わせで返ったIPv4アドレス「${target.ipv4Addresses.join("、")}」と見比べます。`;
    }
    return mapped;
  });
}

const helpLines = [
  "使えるコマンド:",
  "  ipconfig                         PCのIP設定を表示",
  "  arp -a                           IPとMACの対応を表示",
  "  nslookup <ドメイン名>            名前をIPへ変換",
  "  ping <ドメイン名またはIP>        相手まで届くか確認",
  "  traceroute <ドメイン名またはIP>  通過するルータを確認",
  "  curl https://<ドメイン名>        HTTPSまで確認",
  "  clear / help                     画面消去 / ヘルプ",
];

function normalizeTarget(input: string): string {
  return input
    .replace(/^https?:\/\//i, "")
    .replace(/\/.*$/, "")
    .replace(/:\d+$/, "")
    .trim();
}

function missingArgument(raw: string, command: string, example: string): ParsedPracticeCommand {
  return {
    kind: "OUTPUT",
    raw,
    success: false,
    lines: [`❌ ${command} の調査相手が入力されていません。`, `使い方: ${command} <相手>`, `例: ${example}`],
    inference: "コマンド名の後ろに、調べたいドメイン名またはIPアドレスを入力します。",
  };
}

export function parsePracticeCommand(value: string, learningTarget?: LearningTarget): ParsedPracticeCommand {
  const raw = value.trim();
  if (!raw) return { kind: "OUTPUT", raw, success: false, lines: ["コマンドを入力してください。"], inference: "help と入力すると、使えるコマンドを確認できます。" };

  const [commandInput = "", ...args] = raw.split(/\s+/);
  const command = commandInput.toLowerCase();

  if (command === "clear" || command === "cls") return { kind: "CLEAR", raw };
  if (command === "help" || command === "?") return { kind: "OUTPUT", raw, success: true, lines: helpLines };
  if (["ipconfig", "ifconfig"].includes(command)) return { kind: "LOCAL", raw, command: "IPCONFIG", milestone: "IPCONFIG" };
  if (command === "arp" && args[0]?.toLowerCase() === "-a") return { kind: "LOCAL", raw, command: "ARP", milestone: "ARP" };
  if (command === "arp") {
    return { kind: "OUTPUT", raw, success: false, lines: ["❌ arp のオプションが違います。", "使い方: arp -a"], inference: "-a は、現在覚えているIPアドレスとMACアドレスの一覧を表示する指定です。" };
  }

  if (["nslookup", "ping", "traceroute", "tracert"].includes(command)) {
    if (!args[0]) return missingArgument(raw, command === "tracert" ? "traceroute" : command, `${command === "nslookup" ? `nslookup ${learningTarget?.hostname ?? "www.mext.go.jp"}` : `${command} ${learningTarget?.primaryIpv4 ?? "203.0.113.80"}`}`);
    const originalTarget = args[0];
    const normalizedTarget = normalizeTarget(originalTarget);
    if (normalizedTarget !== originalTarget) {
      return {
        kind: "OUTPUT",
        raw,
        success: false,
        lines: [`❌ URL全体ではなく、名前またはIPだけを指定します: ${originalTarget}`, `修正例: ${command === "tracert" ? "traceroute" : command} ${normalizedTarget}`],
        inference: "https:// は通信方式、/以降はWebページ内の場所です。ネットワーク調査ではまず相手の名前だけを指定します。",
      };
    }
    const tool: DiagnosticTool = command === "nslookup" ? "NSLOOKUP" : command === "ping" ? "PING" : "TRACEROUTE";
    const milestone: PracticeMilestone = tool === "NSLOOKUP" ? "NSLOOKUP" : tool === "TRACEROUTE" ? "TRACEROUTE" : normalizedTarget === "192.168.10.1" ? "PING_GATEWAY" : "PING_WEB";
    return { kind: "DIAGNOSTIC", raw, tool, target: normalizedTarget.toLowerCase(), milestone };
  }

  if (command === "curl") {
    if (!args[0]) return missingArgument(raw, "curl", `curl ${learningTarget?.url ?? "https://www.mext.go.jp/a_menu/shotou/new-cs/1384661.htm"}`);
    if (!/^https:\/\//i.test(args[0])) {
      return { kind: "OUTPUT", raw, success: false, lines: ["❌ この実験ではhttps://で始まるWebサイトのURLを指定します。", `修正例: curl https://${normalizeTarget(args[0])}`], inference: "curlでHTTPSを調べると、WebサーバのIPアドレスまで届くことに加え、証明書の確認と学習指導要領ページの応答まで確かめられます。" };
    }
    return { kind: "DIAGNOSTIC", raw, tool: "HTTPS", target: normalizeTarget(args[0]).toLowerCase(), milestone: "HTTPS" };
  }

  return {
    kind: "OUTPUT",
    raw,
    success: false,
    lines: [`❌ '${commandInput}' はこの実験では使えません。`, "help と入力すると、使えるコマンドを確認できます。"],
    inference: "コマンド名のつづりと、半角スペースを確認します。失敗しても学習記録は壊れません。",
  };
}

export function localPracticeOutput(command: "IPCONFIG" | "ARP", config: InterfaceConfig): { lines: string[]; inference: string } {
  if (command === "ARP") {
    return {
      lines: [
        `Interface: ${config.address}`,
        "Internet Address      Physical Address      Type",
        `${config.gateway.padEnd(21)}02-00-00-00-10-01     dynamic`,
      ],
      inference: "PCは、同じLAN内の出口となるルータについて、IPアドレスとMACアドレスの対応を覚えています。",
    };
  }

  const mask = config.prefix === 24 ? "255.255.255.0" : `/${config.prefix}`;
  return {
    lines: [
      "Windows IP Configuration (学習用)",
      `  IPv4 Address . . . . . : ${config.address}`,
      `  Subnet Mask  . . . . . : ${mask}`,
      `  Default Gateway  . . . : ${config.gateway}`,
      `  DNS Servers  . . . . . : ${config.dns}`,
    ],
    inference: "まず自分のIP設定を確認すると、通信を始める前の誤設定を切り分けられます。",
  };
}

// The rationale belongs in the feedback, after the learner commits to a choice.
const decisions: [string, string, string][] = [
  ["LAN内で出口のIPに対応するMACアドレスを尋ねる", "DNSに出口の機器番号を尋ねる", "WebサーバのMACアドレスをLAN内で尋ねる"],
  ["問い合わせを有線用のフレームに載せ替える", "自分のMACアドレスを出口のものとして返す", "問い合わせの対象をDNSのIPアドレスに変える"],
  ["受信した差込口以外の同じLANの各ポートへ送る", "受信した差込口だけに送り返す", "出口のMACアドレスが判明するまで転送を待つ"],
  ["DNSサーバのIPに向かう経路を選ぶ", "Webサーバの443番に問い合わせる", "送信元のPCに名前の登録内容を尋ねる"],
  ["名前に対応するAレコードを返す", "ページのHTML本文を返す", "ルータのMACアドレスを返す"],
  ["PC宛ての応答をLAN側へ転送する", "応答中のWebサーバのIPへ転送する", "問い合わせ先のDNSへ応答を戻す"],
  ["宛先MACに対応するPC側のポートへ送る", "回答にあるIPを宛先MACとして使う", "受け取ったルータ側のポートへ戻す"],
  ["Webサーバの443番へSYNを送る", "DNSサーバの53番へSYNを送る", "通信路を作る前にGETを送る"],
  ["宛先IPで経路を選び、TTLを1減らす", "送信元IPで経路を選び、TTLを1減らす", "宛先IPで経路を選び、TTLを1増やす"],
  ["SYNに対してSYN/ACKを返す", "SYNに対してページ本文を返す", "DNSに接続開始の通知を返す"],
  ["証明書と暗号化の条件を送る", "秘密鍵とページ本文を送る", "名前に対応するAレコードだけを送る"],
  ["証明書の名前や期限、発行元を確認する", "IPアドレスが分かれば相手を信用する", "ページを取得してから証明書を確認する"],
  ["暗号化した通信路でGETを送る", "DNSにページのパスを送る", "新しい通信路で平文のGETを送る"],
  ["要求のパスに対応するHTMLを応答に入れる", "要求のパスをDNSに登録する", "ページの代わりにSYN/ACKを返す"],
  ["宛先IPを見て校内LAN側に転送する", "暗号化されたHTMLを読んで経路を選ぶ", "送信元のWebサーバへ転送する"],
  ["宛先MACと対応表でポートを選ぶ", "ページのURLでポートを選ぶ", "DNSの登録内容でポートを選ぶ"],
  ["受信したデータを復元し、ブラウザでHTMLを読む", "DNSの応答をページ本文として表示する", "暗号化されたままのデータをHTMLとして読む"],
];

export interface ProtocolDecisionChoice {
  id: string;
  label: string;
  correct: boolean;
}

export function protocolDecisionChoices(step: ProtocolStep): ProtocolDecisionChoice[] {
  const [operation, wrongA, wrongB] = decisions[step.index]!;
  const options: ProtocolDecisionChoice[] = [
    { id: `${step.id}-correct`, label: operation, correct: true },
    { id: `${step.id}-wrong-a`, label: wrongA, correct: false },
    { id: `${step.id}-wrong-b`, label: wrongB, correct: false },
  ];
  const offset = step.index % options.length;
  return [...options.slice(offset), ...options.slice(0, offset)];
}

export function protocolTermIds(step: ProtocolStep): string[] {
  const byProtocol: Record<ProtocolStep["protocol"], string[]> = {
    ARP: ["arp", "broadcast", "mac-address", "frame"],
    DNS: ["dns", "domain", "ttl"],
    TCP: ["tcp", "port", "route"],
    TLS: ["tls", "certificate", "https"],
    HTTPS: ["https", "packet", "port"],
  };
  return byProtocol[step.protocol];
}
