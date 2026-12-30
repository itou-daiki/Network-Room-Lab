import { canOperate, LINK_ROLES } from "../../shared/classroom";
import { tabRooms } from "../roomStorage";
import { FormEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import {
  DEVICES,
  FAULT_DEFINITIONS,
  PHASE_DEFINITIONS,
  ROLE_DEFINITIONS,
  learningScenarioGoal,
  phaseDefinition,
  protocolStepsForTarget,
  reflectionPromptsForTarget,
  roleDefinition,
} from "../../shared/scenario";
import { PHASE_TERM_IDS } from "../../shared/glossary";
import { targetPageLabel, targetPageShortLabel } from "../../shared/learningTarget";
import { learningLead, type LearningLead } from "../../shared/learningLead";
import { PHASE_PRACTICE_REQUIREMENTS, practiceTasksForTarget, protocolDecisionChoices, protocolTermIds, type PracticeMilestone } from "../../shared/practice";
import { CORE_ROLE_IDS, type CoreRoleId } from "../../shared/rolePractice";
import { ipv4Network, protocolReady, validateInterfaceConfig } from "../../shared/network";
import type {
  ClientAction,
  InterfaceConfig,
  ParticipantPublic,
  RoomSnapshot,
  TopologyLink,
} from "../../shared/types";
import { downloadRoomExport } from "../api";
import type { AppSession } from "../session";
import { useRoom } from "../useRoom";
import { ContextTerms, GlossaryPanel } from "./Glossary";
import { DeviceIcon, DeviceRoute } from "./DeviceRoute";
import { DiagnosisReport } from "./DiagnosisReport";
import { DiagnosisRecord, useDiagnosisSelection } from "./DiagnosisRecord";
import { LearningRouteMap } from "./LearningRouteMap";
import { PracticeLab } from "./PracticeLab";
import { RolePracticeLab } from "./RolePracticeLab";
import { QuizRoom } from "./QuizRoom";

interface RoomPageProps {
  session: AppSession;
  onLeave: (lastActivity?: string) => void;
}

interface SharedPanelProps {
  snapshot: RoomSnapshot;
  busy: boolean;
  act: (action: ClientAction) => Promise<void>;
}

function formatTime(value: string): string {
  return new Date(value).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function deviceLabel(id: string): string {
  return DEVICES.find((device) => device.id === id)?.label ?? id;
}

function Brand() {
  return (
    <a className="dit-link" href="https://dit-lab.jp/" target="_blank" rel="noopener noreferrer">
      <img src="/dit-lab.png" alt="DIT-Lab" />
    </a>
  );
}

function PhaseStepper({ snapshot }: { snapshot: RoomSnapshot }) {
  const currentIndex = phaseDefinition(snapshot.room.phase).index;
  return (
    <nav className="phase-stepper" aria-label="学習の進み具合">
      {PHASE_DEFINITIONS.map((phase) => {
        const state = phase.index < currentIndex ? "done" : phase.index === currentIndex ? "current" : "future";
        return (
          <div key={phase.id} className={`phase-step ${state}`} aria-current={state === "current" ? "step" : undefined}>
            <span>{state === "done" ? "✓" : phase.index}</span>
            <div><b>{phase.shortLabel}</b><small>{phase.label}</small></div>
          </div>
        );
      })}
    </nav>
  );
}

function LearningCoach({ lead }: { lead: LearningLead }) {
  const moveToAction = () => {
    if (!lead.targetId) return;
    const target = document.getElementById(lead.targetId);
    if (!target) return;
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "start" });
  };
  return (
    <section id="learning-coach" tabIndex={-1} className={`learning-coach ${lead.state}`} aria-label="次にやること" aria-live="polite">
      <span className="learning-coach-icon" aria-hidden="true">{lead.state === "complete" ? "✓" : lead.state === "waiting" ? "…" : "→"}</span>
      <div className="learning-coach-main">
        <small>いま行う1つの操作</small>
        <b>{lead.title}</b>
        <p>{lead.detail}</p>
      </div>
      <div className="learning-coach-after"><small>終わったら</small><span>{lead.after}</span></div>
      {lead.targetId && <button type="button" onClick={moveToAction}>{lead.targetLabel ?? "その場所へ移動"} ↓</button>}
    </section>
  );
}

function LearningTargetSummary({ snapshot }: { snapshot: RoomSnapshot }) {
  const target = snapshot.room.learningTarget;
  const resolvedAt = target.resolvedAt
    ? new Date(target.resolvedAt).toLocaleString("ja-JP", { dateStyle: "short", timeStyle: "short" })
    : "この部屋では未取得";
  const addresses = target.ipv4Addresses.length > 0 ? target.ipv4Addresses.join("、") : target.primaryIpv4;
  return (
    <details className="target-reference">
      <summary>{target.hostname}　<span>部屋作成時のDNS記録</span></summary>
      <section className="learning-target-summary" aria-label="学習するページと部屋作成時の記録">
        <div className="learning-target-goal">
          <small>{targetPageLabel(target)}</small>
          <code>{target.url}</code>
        </div>
        <div className="learning-target-dns">
          <small>部屋作成時の回答　{resolvedAt}</small>
          <p><b>{target.hostname}</b><i aria-hidden="true">→</i><strong>{addresses}</strong></p>
          <em>{target.resolver} / TTL {target.dnsTtl}秒</em>
        </div>
        <p className="learning-target-note">この記録は部屋を作ったときのものです。今回の模擬通信で回答が届いたかは、実行結果で確かめます。</p>
      </section>
    </details>
  );
}

function SoloProgressControls({
  snapshot,
  busy,
  act,
  practiceCompleted,
  rolePracticeCompleted,
}: SharedPanelProps & { practiceCompleted: ReadonlySet<PracticeMilestone>; rolePracticeCompleted: ReadonlySet<CoreRoleId> }) {
  const current = phaseDefinition(snapshot.room.phase);
  const protocolSteps = protocolStepsForTarget(snapshot.room.learningTarget);
  const practiceTasks = practiceTasksForTarget(snapshot.room.learningTarget);
  const previous = PHASE_DEFINITIONS.find((phase) => phase.index === current.index - 1 && phase.id !== "LOBBY");
  const next = PHASE_DEFINITIONS.find((phase) => phase.index === current.index + 1);
  const protocolIncomplete = snapshot.room.phase === "PROTOCOL" && snapshot.room.protocolIndex < protocolSteps.length;
  const topologyIncomplete = snapshot.room.phase === "TOPOLOGY" && snapshot.room.links.some((link) => !link.up);
  const missingRoles = snapshot.room.phase === "ROLES" ? CORE_ROLE_IDS.filter((roleId) => !rolePracticeCompleted.has(roleId)) : [];
  const rolePracticeIncomplete = missingRoles.length > 0;
  const requiredPractice = PHASE_PRACTICE_REQUIREMENTS[snapshot.room.phase] ?? [];
  const missingPractice = requiredPractice.filter((milestone) => !practiceCompleted.has(milestone));
  const practiceIncomplete = missingPractice.length > 0 || (snapshot.room.phase === "ADDRESSING" && !snapshot.room.configured);
  const explanationIncomplete = requiredPractice.length > 0 && !snapshot.explanations.some((item) => item.participantId === snapshot.viewer.participantId && item.phase === snapshot.room.phase);
  const nextDisabled = rolePracticeIncomplete || protocolIncomplete || topologyIncomplete || practiceIncomplete || explanationIncomplete;
  const progressHint = rolePracticeIncomplete
    ? `下の役割学習で、あと${missingRoles.length}役を「目的・情報・操作・結果・説明」の順に体験します。`
    : protocolIncomplete
    ? `${targetPageShortLabel(snapshot.room.learningTarget)}が表示されるまでの17段階を最後まで進めると、次へ移動できます。`
    : topologyIncomplete
      ? "切断を試した後は、すべての接続を元に戻してから進みます。"
      : snapshot.room.phase === "ADDRESSING" && !snapshot.room.configured
        ? "IP設定を保存してから確認コマンドを試します。"
      : practiceIncomplete
        ? `下のコマンド実験で「${missingPractice.map((milestone) => practiceTasks.find((task) => task.id === milestone)?.label ?? milestone).join("」「")}」を順番に実行します。`
        : explanationIncomplete
          ? "実行結果を観察し、「予想と比べて分かったこと」を10文字以上で説明します。"
          : undefined;

  return (
    <section className="solo-progress" id="solo-progress" aria-label="ひとり学習の進行">
      <div>
        <small>ひとり学習</small>
        <b>{next ? `説明と操作を確認したら「${next.label}」へ進みます。` : "振り返りを保存したら学習完了です。"}</b>
        {progressHint && <span>{progressHint}</span>}
      </div>
      <div className="solo-progress-actions">
        <button className="secondary-button" type="button" disabled={busy || !previous} onClick={() => previous && void act({ type: "CHANGE_PHASE", phase: previous.id })}>← 前へ</button>
        {next && <button className="primary-button" type="button" disabled={busy || nextDisabled} onClick={() => void act({ type: "CHANGE_PHASE", phase: next.id })}>次のステップへ →</button>}
      </div>
    </section>
  );
}

function DeviceNode({
  id,
  label,
  role,
  address,
  active,
  faulted,
}: {
  id: string;
  label: string;
  role: ParticipantPublic["role"] | null;
  address?: string;
  active: boolean;
  faulted: boolean;
}) {
  const definition = role ? roleDefinition(role) : null;
  return (
    <div
      className={`topology-device ${active ? "active" : ""} ${faulted ? "faulted" : ""}`}
      style={{ "--device-accent": definition?.accent ?? "#8da5b6" } as React.CSSProperties}
      data-device={id}
    >
      <span className="device-status" />
      {role && role !== "OBSERVER" ? <DeviceIcon role={role} /> : <div className="device-glyph" aria-hidden="true">◎</div>}
      <b>{label}</b>
      <small>{id === "router" ? `PCの出口（デフォルトゲートウェイ）${address ? ` / ルータのLAN側IP ${address}` : ""}` : address ?? definition?.observes[0] ?? "複数経路"}</small>
      {active && <em>いま処理中</em>}
      {faulted && <em className="fault-tag">障害中</em>}
    </div>
  );
}

function LinkControl({ link, canEdit, busy, act }: { link: TopologyLink; canEdit: boolean; busy: boolean; act: SharedPanelProps["act"] }) {
  return (
    <button
      className={`topology-link ${link.up ? "up" : "down"}`}
      type="button"
      aria-label={`${deviceLabel(link.from)}と${deviceLabel(link.to)}の${link.medium}接続。現在${link.up ? "接続" : "切断"}`}
      title={canEdit ? "押すと、この接続を切断または接続できます" : link.medium}
      disabled={!canEdit || busy}
      onClick={() => void act({ type: "TOGGLE_LINK", linkId: link.id })}
    >
      <i /><span>{link.medium}</span>
    </button>
  );
}

function TopologyPanel({ snapshot, busy, act }: SharedPanelProps) {
  const room = snapshot.room;
  const currentStep = room.phase === "PROTOCOL" ? protocolStepsForTarget(room.learningTarget)[room.protocolIndex] : undefined;
  const canvas = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const view = canvas.current;
    const device = view?.querySelector<HTMLElement>(".topology-device.active");
    if (!view || !device) return;
    const box = device.getBoundingClientRect();
    const frame = view.getBoundingClientRect();
    if (box.left < frame.left || box.right > frame.right) view.scrollLeft += box.left - frame.left - (frame.width - box.width) / 2;
  }, [currentStep?.nodeId]);
  const editableRole = canOperate(room.participants, snapshot.viewer, LINK_ROLES);
  const canEdit = snapshot.viewer.kind === "teacher" || (room.phase === "TOPOLOGY" && (room.learningMode === "SOLO" || Boolean(editableRole)));
  const link = (id: string) => room.links.find((candidate) => candidate.id === id)!;
  const device = (id: string) => room.devices.find((candidate) => candidate.id === id)!;
  const faulted = (id: string) => room.activeFaults.some((fault) => fault.target === id || fault.target.includes(id));

  return (
    <section className="panel topology-panel" id="topology-panel" aria-labelledby="topology-title">
      <div className="panel-heading">
        <div>
          <p className="panel-kicker">通信が通る道</p>
          <h2 id="topology-title">ネットワークの全体図</h2>
        </div>
        <div className="topology-legend"><span><i className="packet-dot" />現在地</span><span><i className="link-dot" />接続中</span></div>
      </div>

      <div ref={canvas} className="topology-canvas" role="region" tabIndex={0} aria-label="機器の接続図。左右のキーで移動できます">
        <div className="topology-mainline">
          <DeviceNode {...device("pc")} active={currentStep?.nodeId === "pc"} faulted={faulted("pc")} />
          <LinkControl link={link("pc-ap")} canEdit={canEdit} busy={busy} act={act} />
          <DeviceNode {...device("ap")} active={currentStep?.nodeId === "ap"} faulted={faulted("ap")} />
          <LinkControl link={link("ap-switch")} canEdit={canEdit} busy={busy} act={act} />
          <DeviceNode {...device("switch")} active={currentStep?.nodeId === "switch"} faulted={faulted("switch")} />
          <LinkControl link={link("switch-router")} canEdit={canEdit} busy={busy} act={act} />
          <DeviceNode {...device("router")} active={currentStep?.nodeId === "router"} faulted={faulted("router")} />
          <LinkControl link={link("router-internet")} canEdit={canEdit} busy={busy} act={act} />
          <DeviceNode {...device("internet")} active={currentStep?.nodeId === "internet"} faulted={false} />
          <div className="server-branch">
            <div>
              <LinkControl link={link("internet-dns")} canEdit={canEdit} busy={busy} act={act} />
              <DeviceNode {...device("dns")} active={currentStep?.nodeId === "dns"} faulted={faulted("dns")} />
            </div>
            <div>
              <LinkControl link={link("internet-web")} canEdit={canEdit} busy={busy} act={act} />
              <DeviceNode {...device("web")} active={currentStep?.nodeId === "web"} faulted={faulted("web")} />
            </div>
          </div>
        </div>
      </div>

      {room.observedSymptoms.length > 0 && room.phase !== "DIAGNOSIS" && snapshot.viewer.kind === "participant" && (
        <div className="symptom-banner" role="status">
          <b>観察された症状</b>
          <span>{room.observedSymptoms.join(" / ")}</span>
        </div>
      )}
    </section>
  );
}

function AddressingMission({ snapshot, busy, act }: SharedPanelProps) {
  const [config, setConfig] = useState<InterfaceConfig>(snapshot.room.interfaceConfig);
  const [triedBadGateway, setTriedBadGateway] = useState(false);
  const saved = snapshot.room.interfaceConfig;
  const canEdit = snapshot.room.learningMode === "SOLO" || canOperate(snapshot.room.participants, snapshot.viewer, ["CLIENT_PC"]);
  useEffect(() => setConfig({ ...saved }), [saved.address, saved.prefix, saved.gateway, saved.dns, canEdit]);
  const configErrors = validateInterfaceConfig(config);
  const modified = config.address !== saved.address || config.prefix !== saved.prefix ||
    config.gateway !== saved.gateway || config.dns !== saved.dns;
  const configSaved = !modified && (snapshot.room.configured ?? snapshot.room.latestEvents.some((event) => event.type === "CONFIGURE_INTERFACE"));
  const addressAction = !canEdit && !configSaved
    ? { title: "PC担当の設定を見ます", detail: "PCの住所と出口の住所を見比べて、どの部分が同じか確かめましょう。" }
    : configSaved
    ? { title: "設定を保存できました", detail: "次は下のコマンド実験で、まずPCの設定を表示し、次に出口のルータまで届くかを確かめます。" }
    : configErrors.length > 0
      ? { title: "赤い理由を読み、「推奨値へ戻す」を押します", detail: "エラーは学習用です。推奨値へ戻せば、元の正しい設定になります。" }
      : modified
        ? { title: "変更はまだ保存されていません", detail: "コマンド実験には保存した設定が使われます。変更を試すには、この設定を保存します。" }
      : triedBadGateway
        ? { title: "「この設定を保存してコマンドで確認」を押します", detail: "PCの住所・範囲・出口・DNSサーバの4項目が推奨設定へ戻っていることを確認してから保存します。" }
        : { title: "まず「誤った出口の設定を試す」を押します", detail: "Webサイトへ届かない設定をわざと体験し、どの項目が原因になるかを赤い説明で確かめます。" };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void act({ type: "CONFIGURE_INTERFACE", ...config });
  };

  return (
    <form className="address-form" onSubmit={submit}>
      <div className="mission-callout">
        <span>この実験の目的</span>
        <p>PCがDNSへ質問し、Webサーバへ「ページをください」と要求し、返事を受け取れる設定を理解します。外部への出口をわざと間違え、通信できない理由を確認してから正しい設定へ戻します。</p>
      </div>
      <div className="inline-learning-lead" role="status"><span>次にやること</span><div><b>{addressAction.title}</b><p>{addressAction.detail}</p></div></div>
      <div className="field-grid">
        <label>PCのIPアドレス<input value={config.address} disabled={!canEdit} onChange={(event) => setConfig({ ...config, address: event.target.value })} /></label>
        <label>同じネットワークの範囲（/ の後ろ）<input type="number" min={1} max={30} value={config.prefix} disabled={!canEdit} onChange={(event) => setConfig({ ...config, prefix: Number(event.target.value) })} /></label>
        <label>外部への出口（デフォルトゲートウェイ）<input value={config.gateway} disabled={!canEdit} onChange={(event) => setConfig({ ...config, gateway: event.target.value })} /></label>
        <label>Webサイト名を調べるDNSサーバ<input value={config.dns} disabled={!canEdit} onChange={(event) => setConfig({ ...config, dns: event.target.value })} /></label>
      </div>
      {canEdit && (
        <div className="address-experiment-actions">
          <button type="button" className={`secondary-button ${!triedBadGateway && !configSaved ? "guide-target" : ""}`} onClick={() => { setTriedBadGateway(true); setConfig({ ...config, gateway: "192.168.20.1" }); }}>誤った出口の設定を試す</button>
          <button type="button" className={`secondary-button ${configErrors.length > 0 ? "guide-target" : ""}`} onClick={() => setConfig({ address: "192.168.10.23", prefix: 24, gateway: "192.168.10.1", dns: "1.1.1.1" })}>推奨値へ戻す</button>
        </div>
      )}
      <div className={`config-feedback ${configErrors.length > 0 ? "failure" : "success"}`} role="status">
        <span>{configErrors.length > 0 ? "!" : "✓"}</span>
        <div><b>{configErrors.length > 0 ? "このままでは通信を始められません" : "IP設定の形式とネットワーク範囲は整っています"}</b>
          {configErrors.length > 0
            ? <ul>{configErrors.map((error) => <li key={error}>{error}</li>)}</ul>
            : <p>保存後は、下のコマンド実験で「PCの設定を表示する」「出口のルータまで届くか確かめる」を順番に行います。</p>}
        </div>
      </div>
      <div className="subnet-check"><span>入力中のネットワーク</span><b>{ipv4Network(config.address, config.prefix) ?? "入力を確認"}</b><span>外部への出口</span><b>{config.gateway || "未入力"}</b></div>
      <ContextTerms ids={PHASE_TERM_IDS.ADDRESSING ?? []} target={snapshot.room.learningTarget} />
      {canEdit ? <button className={`primary-button ${triedBadGateway && configErrors.length === 0 && !configSaved ? "guide-target" : ""}`} disabled={busy || configErrors.length > 0}>この設定を保存してコマンドで確認</button> : <p className="waiting-note">PC担当の設定を観察しています。</p>}
    </form>
  );
}

function ProtocolMission({ snapshot, busy, act }: SharedPanelProps) {
  const [selectedChoiceId, setSelectedChoiceId] = useState<string | null>(null);
  const protocolSteps = protocolStepsForTarget(snapshot.room.learningTarget);
  const pageLabel = targetPageShortLabel(snapshot.room.learningTarget);
  const step = protocolSteps[snapshot.room.protocolIndex];
  const complete = snapshot.room.protocolIndex >= protocolSteps.length;
  const isSolo = snapshot.room.learningMode === "SOLO";
  const choices = useMemo(() => step ? protocolDecisionChoices(step) : [], [step]);
  const selectedChoice = choices.find((choice) => choice.id === selectedChoiceId);
  const canAdvance = step && (isSolo || canOperate(snapshot.room.participants, snapshot.viewer, [step.actorRole]));

  useEffect(() => setSelectedChoiceId(null), [step?.id, snapshot.viewer.role, canAdvance]);

  if (!complete && (!protocolReady(snapshot.room) || snapshot.room.observedSymptoms.length > 0)) {
    return <div className="mission-callout warning diagnosis-hint">
      <span>通信を一時停止しています</span>
      <p>{isSolo ? "「前へ」でIP設定に戻り、推奨値を保存します。接続線も元に戻してから再開しましょう。" :
        "接続線とPCの設定を確認しましょう。先生が条件を元に戻すと、止まった段階から再開できます。"}</p>
    </div>;
  }
  if (complete) {
    return (
      <div className="mission-complete">
        <span>✓</span><h3>Webページが表示されました</h3>
        <p>{pageLabel}を表示するために必要な、名前の確認・接続・暗号化・ページ取得の全17段階を完了しました。</p>
        {(snapshot.viewer.kind === "teacher" || isSolo) && <button className="secondary-button" disabled={busy} onClick={() => void act({ type: "RESET_PROTOCOL" })}>最初から再生</button>}
      </div>
    );
  }

  const activeStep = step!;
  const assignee = snapshot.room.participants.find((p) => p.role === activeStep.actorRole);
  const sharedUnassignedRole = !isSolo && assignee?.connectionState !== "online";
  const next = protocolSteps[activeStep.index + 1];
  const nextOwner = snapshot.room.participants.find(p => p.role === next?.actorRole && p.connectionState === "online");
  const acting = isSolo ? "自分" : sharedUnassignedRole ? assignee ? "班で代行中" : "班で担当" : assignee?.displayName;
  const upcoming = next && !isSolo
    ? `次は${roleDefinition(next.actorRole).shortLabel}（${nextOwner ? nextOwner.id === snapshot.viewer.participantId ? "あなた" : nextOwner.displayName : "班で担当"}）`
    : undefined;
  return (
    <div className="protocol-mission">
      <div className="protocol-breadcrumb" aria-label={`${pageLabel}が表示されるまでに行うこと`}>
        {([
          ["ARP", "近くの機器番号を調べる"],
          ["DNS", "Webサイト名から住所を調べる"],
          ["TCP", "通信路を準備する"],
          ["TLS", "相手確認と暗号化を行う"],
          ["HTTPS", `${pageLabel}を受け取る`],
        ] as const).map(([protocol, purpose]) => (
          <span key={protocol} className={activeStep.protocol === protocol ? "active" : ""} title={purpose}>{protocol}<small>{purpose}</small></span>
        ))}
      </div>
      <div className="step-counter"><span>実験{snapshot.room.protocolRun ?? 1}　全17段階の {activeStep.index + 1}</span><b>{activeStep.title}</b></div>
      <div className="actor-line" role="status">
        <span style={{ background: roleDefinition(activeStep.actorRole).accent }} />
        <b>{roleDefinition(activeStep.actorRole).label}　{acting}</b>
        {canAdvance && !isSolo && <em>{snapshot.viewer.kind === "teacher" ? "先生も進められます" : sharedUnassignedRole ? "班で選べます" : "あなたの番です"}</em>}
        {upcoming && <small>{upcoming}</small>}
      </div>
      <fieldset className="decision-challenge" disabled={!canAdvance || busy}>
        <legend>{canAdvance ? "この機器が次にすることは？" : "担当者が選ぶ操作を予想してみよう"}</legend>
        {choices.map((choice, index) => (
          <button type="button" key={choice.id} className={selectedChoiceId === choice.id ? choice.correct ? "selected correct" : "selected wrong" : ""} aria-pressed={selectedChoiceId === choice.id} onClick={() => setSelectedChoiceId(choice.id)}>
            <span>{String.fromCharCode(65 + index)}</span><b>{choice.label}</b>
          </button>
        ))}
      </fieldset>
      {selectedChoice && (
        <div className={`decision-feedback ${selectedChoice.correct ? "success" : "failure"}`} role="status">
          <span>{selectedChoice.correct ? "✓" : "×"}</span>
          <p><b>{selectedChoice.correct ? "この操作で目的に近づけます" : "いまの機器の目的をもう一度確認します"}</b>{selectedChoice.correct ? activeStep.description : `「${activeStep.title}」を行うために必要な操作はどれか、選択肢をもう一度比べます。`}</p>
        </div>
      )}
      <ContextTerms ids={protocolTermIds(activeStep)} title="この画面で出てきた用語を確認する" target={snapshot.room.learningTarget} />
      {canAdvance ? (
        <button className="primary-button packet-action" disabled={busy || !selectedChoice?.correct} onClick={() => void act({ type: "ADVANCE_PROTOCOL", decision: selectedChoice?.label ?? "" })}>
          この操作で次の段階へ進む <span>→</span>
        </button>
      ) : (
        <p className="waiting-note"><i /> {acting}さんが操作すると自動で次に進みます。</p>
      )}
    </div>
  );
}

function DiagnosisMission({ snapshot }: SharedPanelProps) {
  const key = `network-room-lab:hypothesis:${snapshot.room.code}:${snapshot.viewer.participantId}:${snapshot.room.diagnosisRound}`;
  const [hypothesis, setHypothesis] = useState(() => tabRooms.getItem(key) ?? "");
  const solo = snapshot.room.learningMode === "SOLO";
  const hasFault = snapshot.room.observedSymptoms.length > 0;
  if (snapshot.viewer.kind === "teacher") {
    const count = snapshot.explanations.filter(e => e.phase === "DIAGNOSIS").length;
    return <div className="mission-callout diagnosis-hint"><span>{count}人が説明を保存</span>
      <p>{hasFault ? "同じ回の記録で、どの機器に届き、どこから返事がなかったかを聞きます。修復の前に班の説明を確認してください。" : "正常時の記録を確認し、先生用メニューで障害を1つ選びます。修復後は同じコマンドを試します。"}</p>
      <p>障害を変えると新しい調査に切り替わります。</p></div>;
  }
  const hypotheses = [
    { id: "LINK", label: "PCからルータまでの接続" },
    { id: "GATEWAY", label: "PCの住所・外部への出口・ルータの道案内" },
    { id: "DNS", label: "Webサイト名をIPアドレスへ変えるDNSサーバ" },
    { id: "WEB", label: `Webサイトの証明書または${targetPageShortLabel(snapshot.room.learningTarget)}を返す機能` },
  ];
  return (
    <div className="diagnosis-mission">
      <div className="mission-callout warning diagnosis-hint"><span>{hasFault ? "ページが開きません" : "現在の通信を確認"}</span>
        <p>{hasFault ? "どこまで届いたでしょう。調べる前に原因の予想を1つ選びましょう。" : "正常なときと比べられるよう、同じコマンドで応答を確認しましょう。"}</p>
      </div>
      <div className="hypothesis-choices" role="group" aria-label="原因についての最初の予想">
        {hypotheses.map((item) => (
          <button type="button" key={item.id} className={hypothesis === item.id ? "active" : ""} aria-pressed={hypothesis === item.id} onClick={() => { tabRooms.setItem(key, item.id); setHypothesis(item.id); }}><span>{hypothesis === item.id ? "●" : "○"}</span>{item.label}</button>
        ))}
      </div>
      <p className="diagnosis-next" role="status">{hypothesis && <b>予想をこのタブに記録しました。 </b>}
        {solo ? "traceroute と curl を試し、各機器の記録で予想を確かめましょう。" : "次に、班で確認方法を分担します。自分の機器には何が届きましたか。"}
      </p>
      <ContextTerms ids={PHASE_TERM_IDS.DIAGNOSIS ?? []} title="原因を調べるときに出てきた用語" target={snapshot.room.learningTarget} />
    </div>
  );
}

function ReflectionMission({ snapshot, busy, act }: SharedPanelProps) {
  const reflectionPrompts = reflectionPromptsForTarget(snapshot.room.learningTarget);
  const existing = useMemo(
    () => Object.fromEntries(snapshot.reflections.filter((item) => item.participantId === snapshot.viewer.participantId).map((item) => [item.promptId, item.response])),
    [snapshot.reflections, snapshot.viewer.participantId],
  );
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const responses = { ...existing, ...drafts };

  if (snapshot.viewer.kind === "teacher") {
    return (
      <div className="teacher-reflection-summary">
        <div className="mission-callout"><span>振り返り</span><p>学習者の回答は履歴CSVに含まれます。提出状況を確認して講評してください。</p></div>
        <div className="reflection-count"><b>{snapshot.reflections.length}</b><span>保存済み回答</span></div>
      </div>
    );
  }

  const nextPromptIndex = reflectionPrompts.findIndex((prompt) => existing[prompt.id] === undefined);
  const nextPrompt = nextPromptIndex >= 0 ? reflectionPrompts[nextPromptIndex] : undefined;
  const nextDraftReady = nextPrompt ? (responses[nextPrompt.id]?.trim().length ?? 0) >= 10 : false;

  return (
    <div className="reflection-form">
      <div className="inline-learning-lead" role="status"><span>次にやること</span><div><b>{nextPrompt ? nextDraftReady ? `振り返り ${nextPromptIndex + 1} の「保存」を押します` : `振り返り ${nextPromptIndex + 1} を10文字以上で書きます` : "3つの振り返りを保存できました"}</b><p>{nextPrompt ? nextDraftReady ? "必要なら文を読み直し、保存すると次の問いへ進みます。" : "正解は1つではありません。体験中に確認した情報や選んだ操作を1つ入れます。" : "これで学習完了です。必要なら前の学習段階へ戻って復習できます。"}</p></div></div>
      {snapshot.room.diagnostics.length > 0 && (
        <a className="evidence-jump" href="#diagnosis-record">通信記録に戻って説明を確認・提出する ↓</a>
      )}
      <ContextTerms ids={PHASE_TERM_IDS.REFLECTION ?? []} title="説明に使える用語" target={snapshot.room.learningTarget} />
      {reflectionPrompts.map((prompt, index) => (
        <div className="reflection-item" key={prompt.id}>
          <span>0{index + 1}</span>
          <label>{prompt.label}
            <textarea
              rows={4}
              value={responses[prompt.id] ?? ""}
              onChange={(event) => setDrafts({ ...drafts, [prompt.id]: event.target.value })}
              placeholder="例：PCはWebサイトの住所を調べるために、まずDNSサーバへ質問した。"
            />
          </label>
          <button
            className="secondary-button"
            disabled={busy || (responses[prompt.id]?.trim().length ?? 0) < 10}
            onClick={() => void act({ type: "SUBMIT_REFLECTION", promptId: prompt.id, text: responses[prompt.id] ?? "" })}
          >保存</button>
        </div>
      ))}
    </div>
  );
}

function MissionPanel({ snapshot, busy, act }: SharedPanelProps) {
  const phase = phaseDefinition(snapshot.room.phase);
  const role = snapshot.viewer.role ? roleDefinition(snapshot.viewer.role) : null;
  const goal = learningScenarioGoal(snapshot.room.learningTarget);
  let content: React.ReactNode;

  if (snapshot.room.phase === "LOBBY") {
    content = <div className="waiting-room"><DeviceRoute snapshot={snapshot} active={snapshot.viewer.role !== "OBSERVER" ? snapshot.viewer.role : undefined} /><h3>班の担当</h3><p>空いている機器は班で担当します。あとから参加した人にも役割が割り当てられます。</p><span>{snapshot.room.participants.filter(p => p.connectionState === "online").length} 人接続中 / {snapshot.room.participants.length} 人登録 / 定員 {snapshot.room.capacity} 人</span></div>;
  } else if (snapshot.room.phase === "ROLES") {
    content = snapshot.room.learningMode === "SOLO" ? (
      <div className="solo-role-overview">
        <div className="mission-callout"><span>この実習全体のゴール</span><p><b>{goal.title}</b><br />6つの機器を順番に担当し、それぞれがページ表示のために行う仕事を確かめます。</p><small>{goal.url}</small><p>{goal.detail}</p></div>
        <div className="solo-role-grid">
          {ROLE_DEFINITIONS.filter((definition) => definition.id !== "OBSERVER").map((definition, index) => (
            <article key={definition.id} style={{ "--role-accent": definition.accent } as React.CSSProperties}>
              <span>{String(index + 1).padStart(2, "0")}</span><div><b>{definition.label}</b><small>{definition.description}</small></div>
            </article>
          ))}
        </div>
        <ContextTerms ids={PHASE_TERM_IDS.ROLES ?? []} target={snapshot.room.learningTarget} />
      </div>
    ) : role ? (
      <div className="role-mission" style={{ "--role-accent": role.accent } as React.CSSProperties}>
        <span className="role-id">あなたの担当 / {role.shortLabel.toUpperCase()}</span>
        <h3>{role.label}</h3><p>{role.description}</p>
        <h4>この担当で確認できる情報</h4><div className="tag-list">{role.observes.map((item) => <span key={item}>{item}</span>)}</div>
        <div className="mission-callout"><span>この担当の目的</span><p>下の役割学習で、{targetPageShortLabel(snapshot.room.learningTarget)}を表示するために、この機器が担当する仕事を順番に確かめます。</p></div>
        {snapshot.room.participants.length < 6 && <div className="mission-callout shared-role-callout"><span>担当者がいない機器について</span><p>この班は{snapshot.room.participants.length}人です。割り当てられていない機器の通信段階では、班のみんなが選択肢を操作できます。</p></div>}
        <ContextTerms ids={PHASE_TERM_IDS.ROLES ?? []} target={snapshot.room.learningTarget} />
      </div>
    ) : <p>教員モードです。参加者へ役割を割り当ててください。</p>;
  } else if (snapshot.room.phase === "TOPOLOGY") {
    content = <div className="topology-mission"><div className="mission-callout"><span>この実験の目的</span><p>DNSへの質問とWebサーバへのページ要求が、PCからどの機器を通って校外へ進むかを確かめます。サーバからの答えとページのデータは、同じ機器を反対向きに通ってPCへ戻ります。次に接続線を1本だけ切り、どこから先へ届かなくなるかを確認してから、同じ線を押して元に戻します。</p></div><ul>{snapshot.room.links.map((link) => <li key={link.id}><span className={link.up ? "ok" : "ng"}>{link.up ? "接続中" : "切断"}</span><b>{deviceLabel(link.from)} → {deviceLabel(link.to)}</b><small>{link.medium}</small></li>)}</ul><ContextTerms ids={PHASE_TERM_IDS.TOPOLOGY ?? []} target={snapshot.room.learningTarget} /></div>;
  } else if (snapshot.room.phase === "ADDRESSING") {
    content = <AddressingMission snapshot={snapshot} busy={busy} act={act} />;
  } else if (snapshot.room.phase === "PROTOCOL") {
    content = <ProtocolMission key={snapshot.room.protocolRun} snapshot={snapshot} busy={busy} act={act} />;
  } else if (snapshot.room.phase === "DIAGNOSIS") {
    content = <DiagnosisMission key={snapshot.room.diagnosisRound} snapshot={snapshot} busy={busy} act={act} />;
  } else {
    content = <ReflectionMission snapshot={snapshot} busy={busy} act={act} />;
  }

  return (
    <section className="panel mission-panel" id="mission-panel" tabIndex={-1} aria-labelledby="mission-title">
      <div className="panel-heading"><div><p className="panel-kicker">いま取り組むこと</p><h2 id="mission-title">{phase.label}</h2></div><span className="phase-number">{phase.id === "LOBBY" ? "準備" : `ステップ ${phase.index}`}</span></div>
      <p className="phase-instruction">{phase.instruction}</p>
      {content}
    </section>
  );
}

function PacketInspector({ snapshot }: { snapshot: RoomSnapshot }) {
  const index = snapshot.room.protocolIndex;
  const protocolSteps = protocolStepsForTarget(snapshot.room.learningTarget, snapshot.room.interfaceConfig.address);
  const step = protocolSteps[Math.min(index, protocolSteps.length - 1)]!;
  const complete = index >= protocolSteps.length;
  const role = snapshot.viewer.role;
  const layers = step.layers.filter((layer) => snapshot.viewer.kind === "teacher" || snapshot.room.learningMode === "SOLO" || role === "OBSERVER" || (role && layer.visibleTo.includes(role)));

  return (
    <section className="panel packet-panel" aria-labelledby="packet-title">
      <div className="panel-heading"><div><p className="panel-kicker">流れているデータ</p><h2 id="packet-title">パケットの中身</h2></div><span className={`packet-state ${complete ? "complete" : "moving"}`}>{complete ? "到着" : "通信中"}</span></div>
      <p className="beginner-glossary"><b>パケットとは？</b> DNSへの質問、ページの要求、サーバからの返事などを、ネットワークで運びやすい大きさに分けたまとまりです。この欄には、現在どの内容を運んでいるかが表示されます。</p>
      <div className="packet-meta"><span>通信実験</span><b>実験{snapshot.room.protocolRun ?? 1}</b><span>いまの通信</span><b>{step.protocol}</b></div>
      <div className="packet-layers">
        {layers.map((layer, layerIndex) => (
          <div className={`packet-layer layer-${layer.id}`} key={layer.id}>
            <span>0{layerIndex + 1}</span><div><small>{layer.label}</small><b>{layer.value}</b></div>
          </div>
        ))}
      </div>
      <div className="packet-progress"><div><span>{targetPageShortLabel(snapshot.room.learningTarget)}が表示されるまでの進み具合</span><b>{Math.min(index, protocolSteps.length)} / {protocolSteps.length}</b></div><progress max={protocolSteps.length} value={index} /></div>
      <p className="model-note"><b>学習用モデル</b> まず全体の流れをつかめるよう、細かな処理は省略しています。</p>
    </section>
  );
}

function ParticipantsPanel({ snapshot }: { snapshot: RoomSnapshot }) {
  if (snapshot.room.learningMode === "SOLO") {
    const roles = ROLE_DEFINITIONS.filter((definition) => definition.id !== "OBSERVER");
    return (
      <section className="panel participants-panel" aria-labelledby="participants-title">
        <div className="panel-heading"><div><p className="panel-kicker">一人で順番に体験</p><h2 id="participants-title">あなたが担当する6つの役割</h2></div><span>自分のペースで進行</span></div>
        <div className="participant-list solo-role-list">
          {roles.map((role, index) => <div className="participant solo-role-card" key={role.id}><div className="avatar" style={{ background: role.accent }}>{index + 1}</div><div><b>{role.label}</b><small>{role.observes.slice(0, 2).join("・")}</small></div><em>{role.shortLabel}</em></div>)}
        </div>
      </section>
    );
  }
  return (
    <section className="panel participants-panel" aria-labelledby="participants-title">
      <div className="panel-heading"><div><p className="panel-kicker">一緒に学ぶ仲間</p><h2 id="participants-title">チームメンバーと担当</h2></div><span>{snapshot.room.participants.filter((item) => item.connectionState === "online").length} 人が接続中</span></div>
      <div className="participant-list">
        {snapshot.room.participants.map((participant) => {
          const role = roleDefinition(participant.role);
          return <div className="participant" key={participant.id}><span className={`presence ${participant.connectionState}`} /><div className="avatar" style={{ background: role.accent }}>{participant.displayName.slice(0, 1).toUpperCase()}</div><div><b>{participant.displayName}</b><small>{role.label}・{participant.connectionState === "online" ? "接続中" : "切断中"}</small></div><em>{role.shortLabel}</em></div>;
        })}
        {snapshot.room.participants.length === 0 && <p className="empty-state">まだ参加者はいません。部屋コードを伝えて、参加を待ちましょう。</p>}
      </div>
    </section>
  );
}

function EventPanel({ snapshot }: { snapshot: RoomSnapshot }) {
  const events = snapshot.room.latestEvents.slice(-12).reverse();
  return (
    <section className="panel events-panel" aria-labelledby="events-title">
      <div className="panel-heading"><div><p className="panel-kicker">これまでの操作</p><h2 id="events-title">{snapshot.room.learningMode === "SOLO" ? "あなたの活動履歴" : "チームの活動履歴"}</h2></div><span>更新 {snapshot.room.version}</span></div>
      <div className="event-list">
        {events.map((event) => <div className="event-row" key={event.id}><time>{formatTime(event.createdAt)}</time><i /><div><b>{event.summary}</b><small>操作記録 #{event.id}</small></div></div>)}
      </div>
    </section>
  );
}

function TeacherPanel({ snapshot, busy, act, session }: SharedPanelProps & { session: AppSession }) {
  const [message, setMessage] = useState(snapshot.room.teacherMessage);
  const [exporting, setExporting] = useState(false);
  useEffect(() => setMessage(snapshot.room.teacherMessage), [snapshot.room.teacherMessage]);

  const exportData = async () => {
    setExporting(true);
    try { await downloadRoomExport(session.code, session.token); } finally { setExporting(false); }
  };

  return (
    <section className="panel teacher-panel" id="teacher-panel" aria-labelledby="teacher-title">
      <div className="panel-heading"><div><p className="panel-kicker">先生用メニュー</p><h2 id="teacher-title">授業の進行とサポート</h2></div><button className="secondary-button" disabled={exporting} onClick={() => void exportData()}>{exporting ? "出力中…" : "記録をCSVで保存"}</button></div>
      <div className="teacher-grid">
        <div>
          <h3>学習段階</h3>
          <div className="teacher-phase-buttons">{PHASE_DEFINITIONS.map((phase) => <button type="button" aria-current={snapshot.room.phase === phase.id ? "step" : undefined} key={phase.id} className={snapshot.room.phase === phase.id ? "active" : ""} disabled={busy} onClick={() => void act({ type: "CHANGE_PHASE", phase: phase.id })}><span>{phase.index}</span>{phase.shortLabel}</button>)}</div>
          {snapshot.room.phase === "PROTOCOL" && snapshot.room.protocolIndex > 0 && snapshot.room.protocolIndex < 17 && (
            <button className="secondary-button replay-protocol" type="button" disabled={busy}
              onClick={() => void act({ type: "RESET_PROTOCOL" })}>通信実験だけを第1段階に戻す</button>
          )}
          <label className="teacher-message">チームへの指示<div><input maxLength={240} value={message} onChange={(event) => setMessage(event.target.value)} /><button disabled={busy || !message.trim()} onClick={() => void act({ type: "TEACHER_MESSAGE", text: message })}>送信</button></div></label>
        </div>
        <div>
          <h3>役割割当　{snapshot.room.participants.filter(p => p.connectionState === "online").length}人接続中 / 定員{snapshot.room.capacity}人</h3>
          {!snapshot.room.participants.length && <p className="assignment-guide">まだ登録がありません。部屋コード {snapshot.room.code} で途中からも参加できます。</p>}
          <p className="assignment-guide">担当済みの役を選ぶと交代します。未割当の役と切断中の役は班で操作できます。</p>
          <div className="role-assignments">{snapshot.room.participants.map((participant) => <label key={participant.id}><span>{participant.displayName}<small>{participant.connectionState === "offline" ? "切断中" : snapshot.explanations.some(e => e.phase === snapshot.room.phase && e.participantId === participant.id && (e.phase !== "ROLES" || e.role === participant.role)) ? "説明済み" : "接続中"}</small></span><select aria-label={`${participant.displayName}の担当`} value={participant.role} disabled={busy} onChange={(event) => void act({ type: "ASSIGN_ROLE", participantId: participant.id, role: event.target.value as ParticipantPublic["role"] })}>{ROLE_DEFINITIONS.map((role) => <option value={role.id} key={role.id}>{role.label}</option>)}</select></label>)}</div>
        </div>
        <div>
          <h3>学習用の障害を起こす</h3>
          <div className="fault-controls">{FAULT_DEFINITIONS.map((fault) => { const active = snapshot.room.activeFaults.some((item) => item.type === fault.type); return <button key={fault.type} type="button" className={active ? "active" : ""} aria-pressed={active} disabled={busy} title={fault.hint} onClick={() => void act(active ? { type: "CLEAR_FAULT", faultType: fault.type } : { type: "INJECT_FAULT", faultType: fault.type })}><span>{active ? "×" : "+"}</span>{fault.label}</button>; })}</div>
          {snapshot.room.activeFaults.length > 0 && <button className="clear-faults" disabled={busy} onClick={() => void act({ type: "CLEAR_FAULT" })}>すべて修復</button>}
        </div>
      </div>
    </section>
  );
}

// The classroom roster stays in join order, including disconnected seats.
// Number the whole roster on a collision, so swapping roles or editing a
// report never moves a number to another person. Keep the stored names intact.
function classroomLabels(snapshot: RoomSnapshot | null): RoomSnapshot | null {
  if (snapshot?.room.learningMode !== "CLASSROOM") return snapshot;
  const { room, viewer } = snapshot;
  const names = room.participants.map(p => p.displayName.normalize("NFKC"));
  if (new Set(names).size === names.length) return snapshot;

  const participants = room.participants.map((p, index) => ({
    ...p, displayName: `${index + 1}番 ${p.displayName}`,
  }));
  const labels = new Map(participants.map(p => [p.id, p.displayName]));
  return {
    ...snapshot,
    room: { ...room, participants },
    viewer: viewer.participantId ? { ...viewer, displayName: labels.get(viewer.participantId) ?? viewer.displayName } : viewer,
    explanations: snapshot.explanations.map(item => ({
      ...item, displayName: labels.get(item.participantId) ?? item.displayName,
    })),
  };
}

export function RoomPage({ session, onLeave }: RoomPageProps) {
  const { snapshot: received, connectionStatus, error, busy, act: submit, performAction, dismissError } = useRoom(session);
  const snapshot = useMemo(() => classroomLabels(received), [received]);
  // Button actions report failures in the room alert. Forms that need to distinguish
  // a saved submission from a failed one await the original rejecting promise.
  const act = (action: ClientAction) => submit(action).catch(() => undefined);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [practiceCompleted, setPracticeCompleted] = useState<Set<PracticeMilestone>>(() => new Set());
  const [localRoles, setRolePracticeCompleted] = useState<Set<CoreRoleId>>(() => new Set());
  const selection = useDiagnosisSelection(snapshot);
  const phase = snapshot?.room.phase;
  const run = snapshot?.room.protocolRun ?? 1;
  const exercise = phase === "DIAGNOSIS" ? `DIAGNOSIS:${snapshot?.room.diagnosisRound}`
    : phase === "PROTOCOL" && run > 1 ? `PROTOCOL:${run}` : phase;
  // A newly assigned task may replace a much taller page. Avoid leaving a
  // learner looking at the footer. Ordinary room updates never move focus.
  const task = snapshot && `${exercise}:${snapshot.viewer.role}`;
  const previousTask = useRef<string | null>(null);
  useLayoutEffect(() => {
    const changed = previousTask.current && previousTask.current !== task;
    previousTask.current = task;
    if (!changed || session.mode === "teacher") return;
    const id = phase === "ROLES" ? "role-practice-lab" : phase === "PROTOCOL" ? "mission-panel" : "learning-coach";
    const section = document.getElementById(id);
    section?.focus({preventScroll: true});
    section?.scrollIntoView({block: "start", behavior: "instant"});
  }, [task, phase, session.mode]);
  const practiceStorageKey = snapshot?.viewer.participantId ? `network-room-lab:practice:${snapshot.room.code}:${snapshot.viewer.participantId}:${exercise}` : undefined;
  const rolePracticeStorageKey = snapshot?.viewer.participantId ? `network-room-lab:role-practice:${snapshot.room.code}:${snapshot.viewer.participantId}` : undefined;

  useEffect(() => {
    if (!practiceStorageKey) return;
    try {
      const saved = JSON.parse(tabRooms.getItem(practiceStorageKey) ?? "[]") as PracticeMilestone[];
      setPracticeCompleted(new Set(saved));
    } catch {
      setPracticeCompleted(new Set());
    }
  }, [practiceStorageKey]);

  useEffect(() => {
    if (!rolePracticeStorageKey) return;
    try {
      const saved = JSON.parse(tabRooms.getItem(rolePracticeStorageKey) ?? "[]") as CoreRoleId[];
      setRolePracticeCompleted(new Set(saved.filter((roleId) => CORE_ROLE_IDS.includes(roleId))));
    } catch {
      setRolePracticeCompleted(new Set());
    }
  }, [rolePracticeStorageKey]);

  if (!snapshot) {
    return <div className="loading-screen"><Brand /><div className="loader"><i /><i /><i /></div><p>{error ?? "実験ルームへ接続しています…"}</p>{error && <button className="secondary-button" onClick={() => onLeave()}>トップへ戻る</button>}</div>;
  }

  if (snapshot.room.learningMode === "QUIZ") {
    return <QuizRoom snapshot={snapshot} connectionStatus={connectionStatus} error={error} busy={busy} act={submit} dismissError={dismissError} onLeave={() => onLeave(session.mode === "teacher" ? "先生・知識確認" : "知識確認・自分の回答")} session={session} />;
  }

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(snapshot.room.code);
      setCopyError(false);
    } catch {
      setCopyError(true);
      return;
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };
  const isSolo = snapshot.room.learningMode === "SOLO";
  const lastRole = session.mode === "teacher" ? "先生" : isSolo ? "ひとり学習" : roleDefinition(snapshot.viewer.role ?? "OBSERVER").shortLabel;
  const seat = snapshot.room.participants.findIndex(p => p.id === snapshot.viewer.participantId);
  const activity = [seat >= 0 && !isSolo ? `${seat + 1}番` : "", lastRole, phaseDefinition(snapshot.room.phase).label].filter(Boolean).join(" ・ ");
  const focusedRolePractice = snapshot.room.phase === "ROLES" && snapshot.viewer.kind !== "teacher";
  const rolePracticeCompleted = isSolo || snapshot.viewer.kind === "teacher"
    ? localRoles
    : new Set(CORE_ROLE_IDS.filter(role => snapshot.explanations.some(item =>
        item.phase === "ROLES" && item.role === role && item.participantId === snapshot.viewer.participantId)));
  const focusedSoloPhase = isSolo && snapshot.room.phase !== "ROLES";
  const investigating = snapshot.room.phase === "DIAGNOSIS";
  const reviewing = snapshot.room.phase === "REFLECTION" && snapshot.room.diagnostics.length > 0;
  const report = (investigating || reviewing) && (
    <DiagnosisReport key={selection.current?.id ?? selection.scope} snapshot={snapshot}
      busy={busy} act={submit} selection={selection} />
  );
  const record = (investigating || reviewing) && (
    <DiagnosisRecord snapshot={snapshot} selection={selection}>
      {report}
    </DiagnosisRecord>
  );
  const showPractice = Boolean(PHASE_PRACTICE_REQUIREMENTS[snapshot.room.phase]);
  const nextAction = learningLead(snapshot, practiceCompleted, rolePracticeCompleted);
  const activeProtocolStep = protocolStepsForTarget(snapshot.room.learningTarget)[snapshot.room.protocolIndex];
  const routeFocus = snapshot.room.phase === "ADDRESSING"
    ? "gateway"
    : snapshot.room.phase === "PROTOCOL" && activeProtocolStep?.protocol === "DNS"
      ? "dns"
      : snapshot.room.phase === "PROTOCOL" && activeProtocolStep?.protocol !== "ARP"
        ? "web"
        : "all";
  const activeRouteNode = snapshot.room.phase === "ADDRESSING"
    ? "pc"
    : snapshot.room.phase === "PROTOCOL"
      ? activeProtocolStep?.nodeId
      : undefined;

  const completeRolePractice = (roleId: CoreRoleId) => setRolePracticeCompleted((current) => {
    if (!isSolo && snapshot.viewer.kind !== "teacher") return current;
    const next = new Set(current).add(roleId);
    if (rolePracticeStorageKey) tabRooms.setItem(rolePracticeStorageKey, JSON.stringify([...next]));
    return next;
  });
  const completePractice = (milestone: PracticeMilestone) => setPracticeCompleted((current) => {
    const next = new Set(current).add(milestone);
    if (practiceStorageKey) tabRooms.setItem(practiceStorageKey, JSON.stringify([...next]));
    return next;
  });

  const roomCode = (
    <button className="room-code dit-numbers" onClick={() => void copyCode()}>
      <span>部屋コード</span><b>{snapshot.room.code}</b><em>{copied ? "コピー済み" : "コピー"}</em>
    </button>
  );

  return (
    <div className="room-shell">
      <header className="room-header">
        <div className="room-brand"><Brand /><div>
          <b>Network Room Lab</b>
          <h1>{snapshot.room.title}</h1>
        </div></div>
        <div className="room-heading">
          {isSolo ? <span className="solo-mode-badge">ひとり学習</span> :
            session.mode === "teacher" || phase === "LOBBY" ? roomCode :
            <details className="room-info">
              <summary>部屋情報</summary>
              <div>
                <strong>{snapshot.viewer.displayName} ・ {lastRole}</strong>
                {roomCode}
              </div>
            </details>}
        </div>
        <div className="room-user">
          <span className={`connection-badge ${connectionStatus}`}><i />{connectionStatus === "online" ? "同期中" : connectionStatus === "connecting" ? "接続中" : "再接続中"}</span>
          <div><b>{snapshot.viewer.displayName}</b>
            {session.mode !== "teacher" && <small>{isSolo ? "ひとり学習者" : roleDefinition(snapshot.viewer.role ?? "OBSERVER").label}</small>}
          </div>
          <button onClick={() => onLeave(activity)} aria-label="部屋から退出">退出</button>
        </div>
      </header>

      {(!focusedRolePractice || !isSolo) && <div className="teacher-message-banner"><span>{isSolo ? "学習ガイド" : "先生からの案内"}</span><p>{snapshot.room.teacherMessage}</p></div>}
      <LearningTargetSummary snapshot={snapshot} />
      <PhaseStepper snapshot={snapshot} />
      {!focusedRolePractice && <LearningCoach lead={nextAction} />}
      {snapshot.viewer.kind === "teacher" && <TeacherPanel snapshot={snapshot} busy={busy} act={act} session={session} />}
      {!investigating && !reviewing && phase !== "ROLES" && phase !== "LOBBY" &&
        <details className="route-reference" key={phase}>
          <summary>経路図　名前を調べる往復とページを受け取る往復</summary>
          <LearningRouteMap activeNodeId={activeRouteNode} focus={routeFocus} target={snapshot.room.learningTarget} />
        </details>}
      {isSolo && snapshot.room.phase !== "ROLES" && <SoloProgressControls snapshot={snapshot} busy={busy} act={act} practiceCompleted={practiceCompleted} rolePracticeCompleted={rolePracticeCompleted} />}
      {copyError && <div className="room-error" role="alert">コピーできませんでした。部屋コードは {snapshot.room.code} です。<button onClick={() => setCopyError(false)}>閉じる</button></div>}
      {error && <div className="room-error" role="alert"><span>!</span>{error}<button onClick={dismissError}>閉じる</button></div>}

      <main className={`room-grid ${phase === "LOBBY" ? "arriving" : ""} ${investigating || reviewing ? "has-records" : ""} ${focusedRolePractice ? "focused-learning" : focusedSoloPhase ? "guided-learning" : investigating || reviewing ? "investigating" : ""}`}>
        {focusedRolePractice ? (
          <>
            <RolePracticeLab
              snapshot={snapshot}
              completed={rolePracticeCompleted}
              onComplete={completeRolePractice}
              act={submit}
              busy={busy}
              onContinue={isSolo ? () => void act({ type: "CHANGE_PHASE", phase: "TOPOLOGY" }) : undefined}
            />
            <details className="learning-support-drawer">
              <summary><span>＋</span><div><b>いまの操作を別の図や用語説明でも確認する</b><small>役割の5段階を終えてから、通信全体を見直したいときに開きます</small></div></summary>
              <div className="room-support-grid">
                <TopologyPanel snapshot={snapshot} busy={busy} act={act} />
                {!investigating && !reviewing && <PacketInspector snapshot={snapshot} />}
                <GlossaryPanel target={snapshot.room.learningTarget} />
              </div>
            </details>
          </>
        ) : focusedSoloPhase ? (
          <>
            <MissionPanel snapshot={snapshot} busy={busy} act={act} />
            {record}
            {snapshot.room.phase === "TOPOLOGY" && <TopologyPanel snapshot={snapshot} busy={busy} act={act} />}
            {showPractice && <PracticeLab onSelectEvidence={selection.choose} onDiagnostic={selection.onResult} key={exercise} snapshot={snapshot} busy={busy} act={performAction} completed={practiceCompleted} onComplete={completePractice} />}
            <details className="learning-support-drawer">
              <summary><span>＋</span><div><b>いまの操作を別の資料でも確認する</b><small>通信の全体図、データの中身、これまでの操作、用語説明を見直せます</small></div></summary>
              <div className="room-support-grid">
                {snapshot.room.phase !== "TOPOLOGY" && <TopologyPanel snapshot={snapshot} busy={busy} act={act} />}
                {!investigating && !reviewing && <PacketInspector snapshot={snapshot} />}
                <EventPanel snapshot={snapshot} />
                <GlossaryPanel target={snapshot.room.learningTarget} />
              </div>
            </details>
          </>
        ) : (
          <>
            {!investigating && !reviewing && <section className="network-observation-stack" aria-label="通信経路と流れているデータ">
              <TopologyPanel snapshot={snapshot} busy={busy} act={act} />
              <PacketInspector snapshot={snapshot} />
            </section>}
            <MissionPanel snapshot={snapshot} busy={busy} act={act} />
            {record}
            {snapshot.room.phase === "ROLES" && <RolePracticeLab snapshot={snapshot} completed={rolePracticeCompleted} onComplete={completeRolePractice} act={submit} busy={busy} />}
            {showPractice && <PracticeLab onSelectEvidence={selection.choose} onDiagnostic={selection.onResult} key={exercise}
              snapshot={snapshot}
              busy={busy}
              act={performAction}
              completed={practiceCompleted}
              onComplete={completePractice}
            />}
            <ParticipantsPanel snapshot={snapshot} />
            <EventPanel snapshot={snapshot} />
            <GlossaryPanel target={snapshot.room.learningTarget} />
          </>
        )}
      </main>

      <footer className="room-footer"><span>Created by Dit-Lab,(Daiki ITO)</span><span>学習用ネットワークシミュレーション <i className={connectionStatus} /></span></footer>
    </div>
  );
}
