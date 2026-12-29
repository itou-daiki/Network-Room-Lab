import { useState } from "react";

import { CORE_ROLE_IDS } from "../../shared/rolePractice";
import { roleDefinition } from "../../shared/scenario";
import type { RoomSnapshot } from "../../shared/types";

export function DiagnosisRecord({ snapshot }: { snapshot: RoomSnapshot }) {
  const { room, viewer } = snapshot;
  const [selected, setSelected] = useState("");
  const entries = room.diagnostics;
  const latest = entries.at(-1);
  const current = entries.find((item) => item.id === selected) ?? latest;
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
        <span aria-live="polite">{latest ? `最新は第${latest.attempt}回` : "未実行"}</span>
      </div>
      <div className="record-content">
        {current ? (
          <>
            <label>
              比べる通信
              <select value={current.id} onChange={(event) => setSelected(event.target.value)}>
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
            <div className="record-target">{author(current.actorId)}　<code>{current.target}</code></div>
            <p>
              {canCompare
                ? "問い合わせを受けた機器と、応答を返した機器を比べましょう。"
                : "班で同じ回を選び、自分の機器で見えた事実を伝えましょう。説明を保存すると全役の記録を読めます。"}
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
                          {mine ? "自分" : assigned?.connectionState === "online" ? assigned.displayName : "班で担当"}
                        </small>
                      )}
                    </dt>
                    <dd>{fact ?? <span>担当者に聞こう</span>}</dd>
                  </div>
                );
              })}
            </dl>
            {current.inference && (
              <details>
                <summary>この結果の読み方を確認する</summary>
                <p>{current.inference}</p>
              </details>
            )}
            <small>同じ条件で試した直近12回を表示します。</small>
          </>
        ) : (
          <p>
            {solo
              ? "コマンド実験で通信を試すと、6つの機器の記録が並びます。"
              : "班の誰かが ping、nslookup、traceroute、curl を試すと、同じ回の記録が届きます。機器ごとに、何を受け取り、何を返したかを確かめましょう。"}
          </p>
        )}
      </div>
    </section>
  );
}
