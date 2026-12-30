import { useState, type ReactNode } from "react";
import { tabRooms } from "../roomStorage";

import { CORE_ROLE_IDS } from "../../shared/rolePractice";
import { DeviceRoute, assignedTo } from "./DeviceRoute";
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
  // Use only the observations released for this attempt. An empty Web
  // log is expected if the PC never sent a connection request.
  const missing = current?.inference
    ? Object.values(current.observations ?? {}).filter(text => text.includes("受信記録なし"))
    : [];
  const webNotSent = current?.tool === "HTTPS" && current.observations?.CLIENT_PC?.includes("接続要求は未送信");
  const author = (id: string) => room.participants.find((p) => p.id === id)?.displayName ?? "先生";
  const solo = room.learningMode === "SOLO";
  const canCompare =
    viewer.kind === "teacher" ||
    solo ||
    snapshot.explanations.some((e) => e.participantId === viewer.participantId && e.phase === "DIAGNOSIS");
  return (
    <section id="diagnosis-record" className="diagnosis-record" aria-labelledby="record-title" tabIndex={-1}>
      <div className="record-bar">
        <h2 id="record-title">機器ごとの通信記録</h2>
        {latest && <span className="record-status" aria-live="polite">
          {solo ? "ひとり学習" : canCompare ? "班で照合" : "提出前"}　調査{latest.investigation ?? 1}
        </span>}
      </div>
      <div className="record-content">
        {latest && <div className="record-pick">
          <label>比べる通信
            <select value={current?.id ?? ""} onChange={event => choose(event.target.value)}>
              {!current && <option value="" disabled>回を選び直す</option>}
              {entries.slice().reverse().map(item => (
                <option key={item.id} value={item.id}>第{item.attempt}回　{item.tool}</option>
              ))}
            </select>
          </label>
          {current && <div className="record-target">
            実行　{author(current.actorId)}　<code>{current.target}</code>
          </div>}
          {current !== latest && <button type="button" onClick={() => choose(latest.id)}>最新の第{latest.attempt}回へ</button>}
        </div>}
        {current ? (
          <>
            <DeviceRoute snapshot={snapshot} active={!solo && viewer.role !== "OBSERVER" ? viewer.role : undefined} />
            <div className="record-workspace">
              <div className="observations">
                <div className="observation-head">
                  <h3>{canCompare ? "機器ごとの観察" : "自分と班で担当する機器"}</h3>
                  <a className="evidence-jump" href="#diagnosis-report" onClick={() => choose(current.id)}>
                    {viewer.kind === "teacher" ? "班の説明へ" : canCompare && !solo ? "照合する" : "説明を書く"}
                  </a>
                </div>
                <dl>
                  {CORE_ROLE_IDS.map(role => {
                    const fact = current.observations?.[role];
                    const mine = !solo && viewer.role === role;
                    return <div key={role} className={mine ? "own-device" : ""}>
                      <dt>
                        <b>{roleDefinition(role).shortLabel}</b>
                        {!solo && <small>{assignedTo(snapshot, role)}</small>}
                      </dt>
                      <dd>{fact ?? <span>担当者に聞こう</span>}</dd>
                    </div>;
                  })}
                </dl>
                {missing.length > 0 && <p className="record-caution">
                  {webNotSent && missing.length === 1
                    ? "Webへの接続要求は未送信です。名前の問い合わせと返事はどこまで届きましたか。"
                    : "受信記録がないときは、直前の転送先と記録漏れの有無も確かめましょう。"}
                </p>}
                {current.inference && <details>
                  <summary>この結果の読み方を確認する</summary>
                  <p>{current.inference}</p>
                </details>}
              </div>
              {children}
            </div>
            <div className="record-foot">
              <small>同じ条件の直近12回を表示</small>
              {room.phase === "DIAGNOSIS" && <a href="#practice-lab">別の通信を試す ↓</a>}
            </div>
          </>
        ) : latest ? (
          <div role="status">選んだ回は直近12回の記録から外れました。根拠にする回を選び直しましょう。{children}</div>
        ) : (
          <p>{solo ? "コマンド実験で通信を試すと、機器ごとに記録が並びます。" :
            "班の誰かが通信を試すと、ここに記録が届きます。"} <a href="#practice-lab">コマンド実験へ ↓</a></p>
        )}
      </div>
    </section>
  );
}
