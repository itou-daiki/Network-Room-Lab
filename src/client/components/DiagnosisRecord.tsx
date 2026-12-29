import { useState, type ReactNode } from "react";
import { tabRooms } from "../roomStorage";

import { CORE_ROLE_IDS } from "../../shared/rolePractice";
import { roleDefinition } from "../../shared/scenario";
import type { DiagnosticEvidence, RoomSnapshot } from "../../shared/types";

export function evidenceLabel(probe: DiagnosticEvidence) {
  return `調査${probe.investigation ?? 1}・第${probe.attempt}回　${probe.tool}`;
}

// An explicit selection or a draft takes priority over incoming results.
// The selection survives a rejoin, but is never carried into a new condition.
export function useDiagnosisSelection(snapshot: RoomSnapshot | null) {
  const [pin, setPin] = useState<{ scope: string; id: string }>();
  const [issued, setIssued] = useState<{ scope: string; id: string }>();
  const room = snapshot?.room;
  const entries = room?.diagnostics ?? [];
  const scope = `network-room-lab:record:${room?.code}:${snapshot?.viewer.participantId ?? "teacher"}:${room?.diagnosisRound}`;
  const active = room?.phase === "DIAGNOSIS" || room?.phase === "REFLECTION";
  const selected = pin?.scope === scope ? pin.id : active ? tabRooms.getItem(scope) : null;
  const id = selected ?? (issued?.scope === scope ? issued.id : undefined);
  const current = id ? entries.find((item) => item.id === id) : entries.at(-1);
  function choose(id: string) {
    if (pin?.scope === scope && pin.id === id) return;
    tabRooms.setItem(scope, id);
    setPin({ scope, id });
  }
  // A delayed response can be older than the entire visible history.
  // Never substitute a peer's most recent result for the caller's.
  function onResult(id: string) {
    setIssued({ scope, id });
  }
  return { current, choose, scope, onResult };
}

export type DiagnosisSelection = ReturnType<typeof useDiagnosisSelection>;

export function DiagnosisRecord({
  snapshot,
  selection,
  children,
}: {
  snapshot: RoomSnapshot;
  selection: DiagnosisSelection;
  children?: ReactNode;
}) {
  const { room, viewer } = snapshot;
  const { current, choose } = selection;
  const entries = room.diagnostics;
  const latest = entries.at(-1);
  const author = (id: string) => room.participants.find((p) => p.id === id)?.displayName ?? "先生";
  const solo = room.learningMode === "SOLO";
  const canCompare =
    viewer.kind === "teacher" ||
    solo ||
    snapshot.explanations.some((e) => e.participantId === viewer.participantId && e.phase === "DIAGNOSIS");
  return (
    <section id="diagnosis-record" className="panel diagnosis-record" aria-labelledby="record-title">
      <div className="panel-heading">
        <h2 id="record-title">機器ごとの通信記録</h2>
        <span aria-live="polite">
          {latest ? `調査${latest.investigation ?? 1}　最新は第${latest.attempt}回` : "未実行"}
        </span>
      </div>
      <div className="record-content">
        {latest && (
          <label>
            比べる通信
            <select value={current?.id ?? ""} onChange={(event) => choose(event.target.value)}>
              {!current && (
                <option value="" disabled>
                  別の回を選んでください
                </option>
              )}
              {entries
                .slice()
                .reverse()
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    第{item.attempt}回　{item.tool}
                  </option>
                ))}
            </select>
          </label>
        )}
        {current ? (
          <>
            <div className="record-target">
              {author(current.actorId)}　<code>{current.target}</code>
            </div>
            <p>
              {canCompare
                ? "送った側と受け取る側の記録を比べましょう。"
                : "班で同じ調査・同じ回を選び、自分の記録を伝えましょう。説明を保存すると全役の記録を読めます。"}
            </p>
            <dl>
              {CORE_ROLE_IDS.map((role) => {
                const assigned = room.participants.find((p) => p.role === role);
                const fact = current.observations?.[role];
                const mine = !solo && viewer.role === role;
                return (
                  <div key={role} className={mine ? "own-device" : ""}>
                    <dt>
                      {roleDefinition(role).shortLabel}
                      {!solo && (
                        <small>
                          {mine
                            ? "自分"
                            : assigned?.connectionState === "online"
                              ? assigned.displayName
                              : "班で担当"}
                        </small>
                      )}
                    </dt>
                    <dd>{fact ?? <span>担当者に聞こう</span>}</dd>
                  </div>
                );
              })}
            </dl>
            {current.inference &&
              current.observations &&
              Object.values(current.observations).some((text) => text.includes("受信記録なし")) && (
                <p className="record-caution">
                  受信記録がなくても、機器の故障とは限りません。直前の転送先と記録漏れの有無を確かめましょう。
                </p>
              )}
            {current.inference && (
              <details>
                <summary>この結果の読み方を確認する</summary>
                <p>{current.inference}</p>
              </details>
            )}
            <a className="evidence-jump" href="#diagnosis-report" onClick={() => choose(current.id)}>
              {viewer.kind === "teacher"
                ? "班の説明を見る"
                : canCompare && !solo
                  ? "班の説明を比べる"
                  : `第${current.attempt}回をもとに説明する`}{" "}
              ↓
            </a>
            <small>同じ条件で試した直近12回を表示します。</small>
          </>
        ) : latest ? (
          <p role="status">選んだ回は直近12回の記録から外れました。根拠にする回を選び直しましょう。</p>
        ) : (
          <p>
            {solo
              ? "コマンド実験で通信を試すと、6つの機器の記録が並びます。"
              : "班の誰かが ping、nslookup、traceroute、curl を試すと、同じ回の記録が届きます。機器ごとに、何を受け取り、何を返したかを確かめましょう。"}
          </p>
        )}
      </div>
      {children}
    </section>
  );
}
