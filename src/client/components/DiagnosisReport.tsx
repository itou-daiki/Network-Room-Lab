import { useState } from "react";
import type { ClientAction, RoomSnapshot } from "../../shared/types";
import { tabRooms } from "../roomStorage";
import { evidenceLabel, type DiagnosisSelection } from "./DiagnosisRecord";

interface Props {
  snapshot: RoomSnapshot;
  selection: DiagnosisSelection;
  busy: boolean;
  act: (action: ClientAction) => Promise<void>;
}

export function DiagnosisReport({ snapshot, selection, busy, act }: Props) {
  const { room, viewer } = snapshot;
  const { current, choose, scope } = selection;
  const solo = room.learningMode === "SOLO";
  const teacher = viewer.kind === "teacher";
  const reports = snapshot.explanations.filter((item) => item.phase === "DIAGNOSIS");
  const mine = reports.find((item) => item.participantId === viewer.participantId);
  const saved = mine?.evidence?.id === current?.id ? mine?.text : undefined;
  const draftKey = `${scope}:draft:${current?.id}`;
  const [draft, setDraft] = useState(() => tabRooms.getItem(draftKey));
  const text = draft ?? saved ?? "";
  const unchanged = saved === text.trim();

  function edit(value: string) {
    if (!current) return;
    choose(current.id);
    tabRooms.setItem(draftKey, value);
    setDraft(value);
  }

  async function save() {
    if (!current) return;
    try {
      await act({ type: "SUBMIT_EXPLANATION", phase: "DIAGNOSIS", diagnosticId: current.id, text });
      tabRooms.removeItem(draftKey);
      setDraft(null);
    } catch {
      // The room alert explains the conflict. Keep this draft with its original probe.
    }
  }

  return (
    <aside id="diagnosis-report" className="practice-observation diagnosis-report">
      {!teacher && (
        <>
          <h3>どの区間を調べますか</h3>
          {current ? (
            <>
              <a className="evidence-label" href="#diagnosis-record">
                {evidenceLabel(current)}　{current.target} ↑
              </a>
              <label>
                その根拠と、まだ断定できないこと
                <textarea
                  rows={4}
                  maxLength={1000}
                  readOnly={busy}
                  value={text}
                  onFocus={() => choose(current.id)}
                  onChange={(event) => edit(event.target.value)}
                  placeholder="機器の記録をもとに、10文字以上で書きましょう。"
                />
              </label>
              <button
                type="button"
                className="primary-button share-explanation-button"
                disabled={busy || text.trim().length < 10 || unchanged}
                onClick={() => void save()}
              >
                {unchanged
                  ? "✓ この回の説明を保存済み"
                  : mine
                    ? "この内容で説明を更新"
                    : solo
                      ? "説明を保存"
                      : "説明を保存して班で照合"}
              </button>
            </>
          ) : room.diagnostics.length ? (
            <a href="#diagnosis-record">根拠にする回を選び直す</a>
          ) : (
            <p>通信を試すと、記録をもとに説明できます。</p>
          )}
        </>
      )}
      {(teacher || mine) && (
        <div className="shared-explanations" aria-label={solo ? "自分の説明" : "みんなの説明"}>
          <div className="shared-explanations-heading">
            <h4>{solo ? "自分の説明" : "みんなの説明"}</h4>
            <span>{reports.length}件</span>
          </div>
          {!reports.length && <p className="shared-explanations-empty">まだ提出はありません。</p>}
          <div className="shared-explanation-list">
            {reports.map((item) => {
              const evidence = item.evidence;
              const available = evidence && room.diagnostics.some((d) => d.id === evidence.id);
              return (
                <article key={item.participantId} className={item === mine ? "mine" : ""}>
                  <header>
                    <b>{item.displayName}</b>
                    {item === mine && <span>自分</span>}
                  </header>
                  {evidence &&
                    (available ? (
                      <a className="evidence-label" href="#diagnosis-record" onClick={() => choose(evidence.id)}>
                        {evidenceLabel(evidence)}　{evidence.target} の記録へ
                      </a>
                    ) : (
                      <span className="evidence-label">
                        {evidenceLabel(evidence)}　{evidence.target}（履歴外）
                      </span>
                    ))}
                  <p>{item.text}</p>
                </article>
              );
            })}
          </div>
        </div>
      )}
    </aside>
  );
}
