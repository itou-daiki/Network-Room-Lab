import { KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";

import {
  PHASE_PRACTICE_REQUIREMENTS,
  localPracticeOutput,
  parsePracticeCommand,
  practiceTasksForTarget,
  type PracticeMilestone,
} from "../../shared/practice";
import { targetPageShortLabel } from "../../shared/learningTarget";
import type { ClientAction, DiagnosticResult, RoomSnapshot } from "../../shared/types";
import { evidenceLabel } from "./DiagnosisRecord";
import { ContextTerms } from "./Glossary";

interface PracticeLabProps {
  onSelectEvidence: (id: string) => void;
  onDiagnostic: (id: string) => void;
  snapshot: RoomSnapshot;
  busy: boolean;
  act: (action: ClientAction) => Promise<DiagnosticResult | undefined>;
  completed: ReadonlySet<PracticeMilestone>;
  onComplete: (milestone: PracticeMilestone) => void;
}

interface TerminalEntry {
  id: number;
  command?: string;
  evidence?: string;
  evidenceId?: string;
  lines: string[];
  success?: boolean;
  inference?: string;
}

const extraProbes: PracticeMilestone[] = ["PING_GATEWAY", "NSLOOKUP", "PING_WEB", "IPCONFIG"];

export function PracticeLab({ onSelectEvidence, onDiagnostic, snapshot, busy, act, completed, onComplete }: PracticeLabProps) {
  const practiceTasks = practiceTasksForTarget(snapshot.room.learningTarget);
  const [input, setInput] = useState("");
  const [prediction, setPrediction] = useState("");
  const [draft, setDraft] = useState<string>();
  const diagnosing = snapshot.room.phase === "DIAGNOSIS";
  const [entries, setEntries] = useState<TerminalEntry[]>([
    { id: 0, lines: ["学習用のコマンド実行画面です。", "課題を選ぶと、ここに結果が表示されます。"] },
  ]);
  const [pending, setPending] = useState<string | null>(null);
  const [commandHistory, setCommandHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const nextEntryId = useRef(1);
  const outputRef = useRef<HTMLDivElement>(null);

  const solo = snapshot.room.learningMode === "SOLO";
  const required = PHASE_PRACTICE_REQUIREMENTS[snapshot.room.phase] ?? [];
  const suggestedIds = diagnosing ? [...required, ...extraProbes] : required;
  const suggestedTasks = suggestedIds.map(id => practiceTasks.find(task => task.id === id)!);
  const completedRequired = required.filter(id => completed.has(id)).length;
  const phaseExplanations = snapshot.explanations.filter((item) => item.phase === snapshot.room.phase);
  const myExplanation = phaseExplanations.find((item) => item.participantId === snapshot.viewer.participantId);
  const observation = draft ?? myExplanation?.text ?? "";
  const explanationSaved = Boolean(myExplanation && myExplanation.text === observation.trim());
  const nextIncompleteTask = suggestedTasks.find((task) => required.includes(task.id) && !completed.has(task.id));
  const predictionReady = diagnosing || prediction.trim().length >= 5;
  const practiceAction = pending
    ? { title: `「${pending}」の結果を待ちます`, detail: "実行結果が表示されたら、どの機器から返事があったかを確認します。" }
    : diagnosing
      ? snapshot.room.diagnostics.length
        ? { title: "機器ごとの通信記録を比べます", detail: "どの回で何が届いたかを根拠に、原因の予想を見直しましょう。" }
        : { title: "予想を確かめるコマンドを選びます", detail: "名前で調べた結果と、IPアドレスで調べた結果はどう違うでしょう。" }
    : snapshot.viewer.kind === "participant" && !predictionReady
      ? { title: "まず「実行前の予想」を5文字以上で書きます", detail: "実行前と後の考えを比べるためです。正解でなくてよく、「届くと思う」だけでも始められます。" }
      : nextIncompleteTask
        ? { title: `左側の「${nextIncompleteTask.label}」を押します`, detail: "ボタンを押すと、表示中のコマンドが自動で実行されます。実行後は中央の「結果から分かること」を読みます。" }
        : observation.trim().length < 10
          ? { title: "右側の説明欄へ、分かったことを1文で書きます", detail: "成功・失敗だけでなく、「どこまで正常だったか」を10文字以上で書きます。" }
          : snapshot.viewer.kind === "participant" && !explanationSaved
            ? { title: "「この説明をみんなに共有」を押します", detail: "ひとり学習でも、保存が完了すると次のステップへ進めるようになります。" }
            : { title: "この実践課題は完了です", detail: "上の学習コーチに表示された次の操作へ進みます。" };

  useEffect(() => {
    outputRef.current?.scrollTo({ top: outputRef.current.scrollHeight, behavior: "instant" });
  }, [entries, pending]);

  const quickCommands = useMemo(
    () => suggestedTasks.map(({ command, label }) => ({ command, label })),
    [suggestedTasks],
  );

  const appendOutput = (entry: Omit<TerminalEntry, "id">) => {
    setEntries((current) => [...current, { ...entry, id: nextEntryId.current++ }]);
  };

  const execute = async (commandValue = input) => {
    const parsed = parsePracticeCommand(commandValue, snapshot.room.learningTarget);
    if (parsed.kind === "CLEAR") {
      setEntries([]);
      setInput("");
      return;
    }

    if (parsed.raw) {
      appendOutput({ command: parsed.raw, lines: [] });
      setCommandHistory((current) => [...current, parsed.raw]);
      setHistoryIndex(commandHistory.length + 1);
    }
    setInput("");

    if (parsed.kind === "OUTPUT") {
      appendOutput({ lines: parsed.lines, success: parsed.success, inference: parsed.inference });
      return;
    }

    if (parsed.kind === "LOCAL") {
      const result = localPracticeOutput(parsed.command, snapshot.room.interfaceConfig);
      appendOutput({ lines: result.lines, success: true, inference: result.inference });
      onComplete(parsed.milestone);
      return;
    }

    setPending(parsed.raw);
    try {
      const result = await act({ type: "RUN_DIAGNOSTIC", tool: parsed.tool, target: parsed.target });
      if (!result) throw new Error("実行結果を取得できませんでした。");
      if (diagnosing) onDiagnostic(result.id);
      appendOutput({ evidenceId: diagnosing ? result.id : undefined, evidence: diagnosing ? evidenceLabel(result) : undefined, lines: result.output, success: result.success, inference: result.inference });
      const target = snapshot.room.learningTarget;
      const expected = parsed.tool === "HTTPS" || parsed.tool === "NSLOOKUP" ? target.hostname
        : parsed.milestone === "PING_GATEWAY" ? "192.168.10.1" : target.primaryIpv4;
      if (parsed.target === expected) onComplete(parsed.milestone);
    } catch (error) {
      appendOutput({
        lines: [error instanceof Error ? error.message : "コマンドを実行できませんでした。"],
        success: false,
        inference: "現在の学習ステップと接続状態を確認して、もう一度試します。",
      });
    } finally {
      setPending(null);
    }
  };

  const onInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || pending || busy) return;
    if (event.key === "Enter") {
      event.preventDefault();
      if (input.trim()) void execute();
      return;
    }
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    if (commandHistory.length === 0) return;
    const nextIndex = event.key === "ArrowUp"
      ? Math.max(0, historyIndex - 1)
      : Math.min(commandHistory.length, historyIndex + 1);
    setHistoryIndex(nextIndex);
    setInput(nextIndex === commandHistory.length ? "" : commandHistory[nextIndex] ?? "");
  };

  return (
    <section className="panel practice-panel" id="practice-lab" aria-labelledby="practice-title">
      <div className="panel-heading practice-heading">
        <div><p className="panel-kicker">{targetPageShortLabel(snapshot.room.learningTarget)}が表示されるまでを、順番に確認</p><h2 id="practice-title">コマンド実験：通信のどこまで正常か確かめる</h2></div>
        <span>{diagnosing && !solo ? "班で分担して確認" : `${completedRequired} / ${required.length} このステップの課題`}</span>
      </div>

      <div className="practice-cycle" aria-label="体験学習の進め方">
        <div><span>1</span><b>予想する</b><small>{diagnosing ? "調べたい原因を選ぶ" : "実行前の考えを書く"}</small></div>
        <i>→</i>
        <div><span>2</span><b>実行する</b><small>コマンドを試す</small></div>
        <i>→</i>
        <div><span>3</span><b>結果を見る</b><small>返事と確認項目を読む</small></div>
        <i>→</i>
        <div><span>4</span><b>説明する</b><small>根拠を言葉にする</small></div>
      </div>

      <div className="inline-learning-lead practice-inline-lead" role="status">
        <span>次にやること</span><div><b>{practiceAction.title}</b><p>{practiceAction.detail}</p></div>
      </div>
      {diagnosing && <a className="record-jump" href="#diagnosis-record">機器ごとの通信記録へ ↑</a>}
      <div className={`practice-layout${diagnosing ? " with-record" : ""}`}>
        <aside className="practice-tasks" aria-label="実践課題">
          <h3>{diagnosing ? solo ? "最初の2つを試します。残りは必要に応じて選びます。" : "予想を確かめる方法を選びます" : "目的を確認してから、課題ボタンを押します"}</h3>
          {suggestedTasks.map((task) => (
            <button type="button" key={task.id} className={completed.has(task.id) ? "done" : (!diagnosing || solo) && task.id === nextIncompleteTask?.id && predictionReady ? "guide-target" : ""} disabled={Boolean(pending) || busy} onClick={() => void execute(task.command)}>
              <span>{completed.has(task.id) ? "✓" : "○"}</span><div><b>{task.label}</b><small><strong>目的：</strong>{task.purpose}</small><code><em>実行するコマンド</em>{task.command}</code><small><strong>結果で見るところ：</strong>{task.observation}</small></div>
            </button>
          ))}
          {!diagnosing && <label className={`practice-note-field ${!predictionReady && snapshot.viewer.kind === "participant" ? "guide-field" : ""}`}>実行前の予想（正解でなくて大丈夫です）
            <textarea rows={3} value={prediction} onChange={(event) => setPrediction(event.target.value)} placeholder="例：出口のルータから返事が来ると思う。" />
            {snapshot.viewer.kind === "participant" && <small>{prediction.trim().length}文字 / まず5文字を目安に予想します（正解でなくて大丈夫）</small>}
          </label>}
        </aside>

        <div className="practice-terminal">
          <div className="terminal-titlebar"><b>学習用の実行結果</b><small>DNSの回答は部屋作成時のものです</small></div>
          <div className="terminal-reading-guide"><span>英語の出力は見本です。実行したら、その下の日本語で結果を確かめましょう。</span></div>
          <div className="terminal-output" ref={outputRef} aria-live="polite">
            {entries.map((entry) => (
              <div className={`terminal-entry ${entry.success === false ? "failure" : entry.success ? "success" : ""}`} key={entry.id}>
                {entry.command && <code><b>$</b> {entry.command}</code>}
                {entry.evidence && (entry.evidenceId && snapshot.room.diagnostics.some(d => d.id === entry.evidenceId)
                  ? <a className="terminal-evidence" href="#diagnosis-record" onClick={() => onSelectEvidence(entry.evidenceId!)}>{entry.evidence} の記録へ ↑</a>
                  : <b>{entry.evidence}（履歴外）</b>)}
                {entry.lines.length > 0 && <pre>{entry.lines.join("\n")}</pre>}
                {entry.success !== undefined && <p>
                  <b>{entry.success === false ? "✕ 失敗" : "✓ 成功"}{entry.inference ? "　この結果から分かること" : "　機器ごとの通信記録を確認しましょう"}</b>
                  {entry.inference}
                </p>}
              </div>
            ))}
            {pending && <div className="terminal-pending"><i /> {pending} を実行しています…</div>}
          </div>
          <div className="quick-command-list" aria-label="コマンドを自分で入力するときの候補">
            {quickCommands.map((item) => <button type="button" key={item.command} disabled={Boolean(pending) || busy} onClick={() => setInput(item.command)} title={item.label}>{item.command}</button>)}
          </div>
          <label className="terminal-input-line"><span>$</span><input aria-label="コマンドを自分で入力" autoCapitalize="none" autoComplete="off" spellCheck={false} value={input} readOnly={Boolean(pending) || busy} aria-busy={Boolean(pending)} onChange={(event) => setInput(event.target.value)} onKeyDown={onInputKeyDown} placeholder="慣れてきたら、コマンドを自分で入力できます" /><button type="button" disabled={Boolean(pending) || busy || !input.trim()} onClick={() => void execute()}>実行</button></label>
        </div>

        {!diagnosing && <aside className="practice-observation">
          <h3>結果を根拠に、分かったことを書く</h3>
          <label>実行前の予想と比べて分かったこと
            <textarea rows={5} maxLength={1000} value={observation} onChange={event => setDraft(event.target.value)}
              placeholder="例：ゲートウェイには届いたので、PCからルータまでは正常だと分かった。" />
          </label>
          <div className={observation.trim().length >= 10 ? "explanation-ready" : "explanation-waiting"}>
            <span>{observation.trim().length >= 10 ? "✓" : "…"}</span>
            <p><b>{observation.trim().length >= 10 ? "説明を保存できます" : "結果を使って1文で説明します"}</b>「成功・失敗」だけでなく、「どの機器までは届いたか」を入れると原因を絞れます。</p>
          </div>
          {snapshot.viewer.kind === "participant" && (
            <button
              type="button"
              className="primary-button share-explanation-button"
              disabled={busy || observation.trim().length < 10 || explanationSaved}
              onClick={() => void act({ type: "SUBMIT_EXPLANATION", phase: snapshot.room.phase, text: observation }).catch(() => undefined)}
            >{solo ? (explanationSaved ? "✓ 説明を保存済み" : "この説明を保存") : explanationSaved ? "✓ 説明を保存・共有済み" : "この説明を保存して、同じ部屋のみんなと共有"}</button>
          )}
          <div className="shared-explanations" aria-label="みんなの説明">
            <div className="shared-explanations-heading"><h4>{solo ? "自分の説明" : "みんなの説明"}</h4><span>{phaseExplanations.length}件</span></div>
            <p className="shared-explanations-guide">{solo ? "保存した説明は読み返して書き直せます。" : "どの結果に注目したかを比べてみましょう。"}</p>
            {phaseExplanations.length === 0
              ? <p className="shared-explanations-empty">表示する説明はまだありません。</p>
              : <div className="shared-explanation-list">{phaseExplanations.map((item) => (
                <article key={`${item.participantId}-${item.phase}`} className={item.participantId === snapshot.viewer.participantId ? "mine" : ""}>
                  <header><b>{item.displayName}</b>{item.participantId === snapshot.viewer.participantId && <span>自分</span>}<time>{new Date(item.submittedAt).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" })}</time></header>
                  <p>{item.text}</p>
                </article>
              ))}</div>}
          </div>
          <ContextTerms ids={["ipconfig", "ping", "nslookup", "traceroute"]} title="この画面で使った確認コマンド" target={snapshot.room.learningTarget} />
        </aside>}
      </div>
    </section>
  );
}
