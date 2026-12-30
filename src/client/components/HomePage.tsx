import { tabRooms } from "../roomStorage";
import { FormEvent, useRef, useState, type KeyboardEvent } from "react";

import {
  MAX_CLASSROOM_BATCH_SIZE,
  MAX_CLASSROOM_GROUP_SIZE,
  MIN_CLASSROOM_GROUP_SIZE,
  buildClassroomRoomRequests,
} from "../../shared/classroom";
import { DEFAULT_TARGET_URL } from "../../shared/learningTarget";
import { QUIZ_AREAS, QUIZ_QUESTIONS } from "../../shared/quiz";
import { createRoom, joinRoom } from "../api";
import { readSessionHistory, type AppSession } from "../session";
import { readTeacherBatches, rememberBatch, type CreatedTeacherRoom } from "../teacherRooms";
import { DeviceGuide } from "./DeviceRoute";
import { GroupSelector } from "./GroupSelector";

interface HomePageProps {
  onEnterRoom: (session: AppSession) => void;
}

type EntryMode = "join" | "quiz" | "solo" | "create";

const normalizeCode = (value: string) =>
  value.normalize("NFKC").toUpperCase().replace(/[^A-Z2-9]/g, "").slice(0, 6);

function navigateTabs(event: KeyboardEvent<HTMLDivElement>) {
  const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
  if (!buttons.length) return;
  const index = buttons.indexOf(event.target as HTMLButtonElement);
  const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: buttons.length - 1 }[event.key];
  if (next === undefined) return;
  event.preventDefault();
  const button = buttons[(next + buttons.length) % buttons.length];
  button?.focus();
  button?.click();
}

export function HomePage({ onEnterRoom }: HomePageProps) {
  const [mode, setMode] = useState<EntryMode>("join");
  const [previousSessions] = useState(readSessionHistory);
  const [displayName, setDisplayName] = useState("");
  const [roomCode, setRoomCode] = useState(() => normalizeCode(new URLSearchParams(window.location.search).get("room") ?? ""));
  const [group, setGroup] = useState(0);
  const [chooseGroup, setChooseGroup] = useState(false);
  const teacher = mode === "quiz" || mode === "create";
  const changeMode = (mode: EntryMode) => { setMode(mode); setError(null); setCopiedRoom(null); };
  const [quizCapacity, setQuizCapacity] = useState(40);
  const [title, setTitle] = useState("情報ネットワーク演習");
  const [capacity, setCapacity] = useState(6);
  const [roomCount, setRoomCount] = useState(10);
  const [targetUrl, setTargetUrl] = useState(DEFAULT_TARGET_URL);
  const [batches, setBatches] = useState(readTeacherBatches);
  const [batchIndex, setBatchIndex] = useState(0);
  const createdRooms = batches[batchIndex] ?? [];
  const [showCreationForm, setShowCreationForm] = useState(false);
  const [createProgress, setCreateProgress] = useState(0);
  const [copiedRoom, setCopiedRoom] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const previousSeat = previousSessions.find((item) => item.code === roomCode && item.mode === "participant");
  const seatChoice = useRef<HTMLParagraphElement>(null);

  function chooseSeat(event: KeyboardEvent<HTMLFormElement>) {
    if (mode !== "join" || !previousSeat || !(event.target instanceof HTMLInputElement)) return;
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    // A corrected code and a typed name do not establish whose seat this is.
    event.preventDefault();
    seatChoice.current?.focus();
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || showingCreatedRooms) return;
    setBusy(true);
    setError(null);
    try {
      if ((mode === "join" || mode === "solo") && !displayName.trim()) throw new Error("表示名を入力してください。");
      if (mode === "quiz") {
        const room = await createRoom({ title: `${title}・知識確認`, capacity: quizCapacity, scenario: "STANDARD_WEB_ACCESS", learningMode: "QUIZ" });
        onEnterRoom({ code: room.code, token: room.teacherToken, mode: "teacher" });
      } else if (mode === "create") {
        const requests = buildClassroomRoomRequests(title, roomCount, capacity, targetUrl);
        const rooms: CreatedTeacherRoom[] = [];
        setCreateProgress(0);
        for (const [index, request] of requests.entries()) {
          try {
            const room = await createRoom(request);
            rooms.push({
              code: room.code,
              teacherToken: room.teacherToken,
              title: request.title,
              capacity: request.capacity,
              learningTarget: room.learningTarget,
              expiresAt: room.expiresAt,
            });
            setBatches(rememberBatch([...rooms]));
            setBatchIndex(0);
            setCreateProgress(index + 1);
          } catch (caught) {
            if (rooms.length > 0) {
              setShowCreationForm(false);
              const reason = caught instanceof Error ? caught.message : "通信エラーが発生しました。";
              throw new Error(`${rooms.length}部屋は作成できましたが、${index + 1}部屋目で停止しました。作成済みの部屋は一覧に残っています。もう一度作る場合は「別の部屋を作る」を押してください。（${reason}）`);
            }
            throw caught;
          }
        }
        setShowCreationForm(false);
      } else if (mode === "solo") {
        const room = await createRoom({
          title: "ひとりで学ぶネットワーク",
          capacity: 1,
          scenario: "STANDARD_WEB_ACCESS",
          learningMode: "SOLO",
          targetUrl,
          displayName,
        });
        if (!room.participantToken) throw new Error("ひとり学習を開始できませんでした。もう一度お試しください。");
        onEnterRoom({ code: room.code, token: room.participantToken, mode: "participant" });
      } else {
        const code = roomCode.trim().toUpperCase();
        if (!/^[A-Z2-9]{6}$/.test(code)) throw new Error("部屋コードは英数字6文字で入力してください。");
        const pending = `network-room-lab:joining:${code}:${displayName.trim()}:${group}`;
        const joinKey = tabRooms.getItem(pending) ??
          Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
        tabRooms.setItem(pending, joinKey);
        const participant = await joinRoom(code, { displayName, group, joinKey });
        tabRooms.removeItem(pending);
        onEnterRoom({ code, token: participant.participantToken, mode: "participant" });
      }
    } catch (caught) {
      const reason = caught instanceof Error ? caught.message : "部屋へ接続できませんでした。";
      if (mode === "join" && reason.includes("班番号")) {
        setChooseGroup(true);
        setError("知識確認の部屋です。班を選んで、もう一度参加してください。");
      } else setError(reason);
    } finally {
      setBusy(false);
    }
  };

  const copyRoomCode = async (code: string) => {
    const text = code === "ALL" ? createdRooms.map((room) =>
      `${room.title}：${room.code}（生徒の参加上限${room.capacity}人）\n学習対象：${room.learningTarget.url}\n「授業に参加」で部屋コードと表示名を入力してください。`
    ).join("\n\n") : code;
    try {
      await navigator.clipboard.writeText(text);
      setError(null);
      setCopiedRoom(code);
      window.setTimeout(() => setCopiedRoom(null), 1600);
    } catch {
      setError("コピーできませんでした。部屋コードを選択してコピーしてください。");
    }
  };

  const showingCreatedRooms = mode === "create" && createdRooms.length > 0 && !showCreationForm && !busy;

  return (
    <main className="landing-shell">
      <header className="landing-nav">
        <div>
          <h1>Network Room Lab</h1>
          <p>機器を分担して、Webページが届くまでを追う</p>
        </div>
        <a className="dit-link" href="https://dit-lab.jp/" target="_blank" rel="noopener noreferrer">
          <img src="/dit-lab.png" alt="DIT-Lab" />
        </a>
      </header>

      <section className={`entry-layout${showingCreatedRooms ? " has-batch" : ""}`}>
        <div>
          <div className="entry-tabs" role="tablist" aria-label="参加方法" onKeyDown={navigateTabs}>
            {(["join", "solo", "create"] as const).map(tab => {
              const selected = tab === "create" ? teacher : mode === tab;
              return <button type="button" role="tab" key={tab} disabled={busy}
                aria-selected={selected} tabIndex={selected ? 0 : -1} aria-controls="entry-panel"
                onClick={() => changeMode(tab === "create" && teacher ? mode : tab)}>
                {{ join: "授業に参加", solo: "ひとりで学ぶ", create: "先生用" }[tab]}
              </button>;
            })}
          </div>

          <form id="entry-panel" onSubmit={submit} onKeyDown={chooseSeat} className="entry-form" role="tabpanel" aria-labelledby="entry-heading">
            {teacher && <div className="teacher-types" role="tablist" aria-label="授業の種類" onKeyDown={navigateTabs}>
              {(["create","quiz"] as const).map(tab => <button key={tab} role="tab" type="button"
                disabled={busy} aria-selected={tab === mode} tabIndex={tab === mode ? 0 : -1} onClick={() => changeMode(tab)}>
                {tab === "create" ? "通信実験を作成" : "知識確認を作成"}
              </button>)}
            </div>}
            {previousSessions.length > 0 && !showingCreatedRooms && <details className="quiz-resume-rooms">
              <summary>前回の部屋を再開する</summary>
              <p>同じ担当と記録で戻れます。共有端末では自分の部屋を選んでください。</p>
              {previousSessions.map(session => <button type="button" disabled={busy} key={session.code + session.mode}
                onClick={() => onEnterRoom(session)}>
                <b>{session.code}</b>
                <span>{session.lastActivity || (session.mode === "teacher" ? "先生として再開" : "前の担当で再開")}</span>
                <span aria-hidden="true">→</span>
              </button>)}
            </details>}
            <div className="entry-heading">
              <div>
                <h2 id="entry-heading">{mode === "join" ? "部屋に入る" : mode === "quiz" ? "全員で使う知識確認" : mode === "solo" ? "ひとりで6つの機器を体験" : showingCreatedRooms ? `作成した部屋（${createdRooms.length}班）` : "班ごとに通信実験の部屋を作る"}</h2>
                <p>{mode === "join" ? "先生から聞いたコードを入力します。" : mode === "quiz" ? "全員が同じコードで参加し、自分の班を選びます。" : mode === "solo" ? "部屋コードは不要です。PCから順番に操作します。" : showingCreatedRooms ? "班ごとにコードを伝え、確認したい班を開きます。" : "1班につき1部屋。空いている役は班で代行できます。"}</p>
              </div>
            </div>

            {mode === "join" ? (
              <>
                <label>
                  部屋コード（6文字）
                  <input
                    className="code-input"
                    autoComplete="one-time-code"
                    inputMode="text"
                    placeholder="A7K9QP"
                    value={roomCode}
                    onChange={(event) => {
                      const next = normalizeCode(event.target.value);
                      if (next === roomCode) return;
                      setRoomCode(next);
                      if (roomCode.length === 6) {
                        setGroup(0);
                        setChooseGroup(false);
                      }
                      setError(null);
                    }}
                    required
                  />
                </label>
                {previousSeat && <>
                  <p className="seat-choice" ref={seatChoice} tabIndex={-1}>自分の席なら再入室、別の人は新規登録。</p>
                  <button className="primary-button resume-seat" type="button" disabled={busy}
                    onClick={() => onEnterRoom(previousSeat)}>
                    <span>{previousSeat.lastActivity || roomCode}</span>前の担当・記録で再入室
                  </button>
                </>}
                <label>
                  あなたの表示名
                  <input
                    autoComplete="off"
                    maxLength={32}
                    placeholder="例：A-12 / やまなし"
                    value={displayName}
                    onChange={(event) => setDisplayName(event.target.value)}
                    required
                  />
                  <small>{previousSeat ? "新規登録でこの端末の再開先が変わります。" : "ニックネームや番号で参加できます。"}</small>
                </label>
                <button type="button" className="group-toggle" aria-expanded={chooseGroup} disabled={busy}
                  onClick={() => { setChooseGroup(!chooseGroup); setGroup(0); setError(null); }}>
                  <span aria-hidden="true">{chooseGroup ? "−" : "＋"}</span>
                  {chooseGroup ? "班の指定をやめる" : "知識確認のときだけ班を選ぶ"}
                </button>
                {chooseGroup && <>
                  <GroupSelector value={group} onChange={(n) => { setGroup(n); setError(null); }} disabled={busy} />
                  <p className="group-info">先生は個人の結果を、参加者は班の集計を見られます。</p>
                </>}
              </>
            ) : mode === "quiz" ? (
              <>
                <label>授業名<input maxLength={60} value={title} onChange={(event) => setTitle(event.target.value)} required /></label>
                <label>参加できる人数（講師を除く）<input type="number" min={1} max={100} value={quizCapacity} onChange={(event) => setQuizCapacity(Number(event.target.value))} required /></label>
                <div className="room-batch-summary"><span>知識確認</span><b>{QUIZ_AREAS.length}領域・全{QUIZ_QUESTIONS.length}問</b><small>個人と班の正答率・回答数を表示します。部屋を作った後、講師が回答を開始します。</small></div>
              </>
            ) : mode === "solo" ? (
              <>
                <label>
                  あなたの表示名
                  <input
                    autoComplete="off"
                    maxLength={32}
                    placeholder="例：やまなし"
                    value={displayName}
                    onChange={(event) => setDisplayName(event.target.value)}
                    required
                  />
                </label>
                <label>
                  調べるページのURL
                  <input
                    type="url"
                    inputMode="url"
                    maxLength={2048}
                    placeholder={DEFAULT_TARGET_URL}
                    value={targetUrl}
                    onChange={(event) => setTargetUrl(event.target.value)}
                    required
                  />
                  <small>https:// から始まる公開ページを指定します。開始時にサイト名をDNSに問い合わせます。</small>
                </label>
              </>
            ) : showingCreatedRooms ? (
              <section className="created-rooms" aria-label="作成した授業部屋">
                {batches.length > 1 && <label>作成した授業を選ぶ
                  <select value={batchIndex} onChange={event => { setBatchIndex(Number(event.target.value)); setCopiedRoom(null); setError(null); }}>
                    {batches.map(([first, ...rest], index) => first && (
                      <option key={first.code} value={index}>{first.title}　{rest.length + 1}部屋（{first.code}）</option>
                    ))}
                  </select>
                </label>}
                <p className="created-rooms-target">学習対象　{createdRooms[0]?.learningTarget.url}</p>
                <div className="created-rooms-actions">
                  <button type="button" className="primary-button" onClick={() => void copyRoomCode("ALL")}>{copiedRoom === "ALL" ? "✓ コピーしました" : "全部屋のコードをまとめてコピー"}</button>
                  <button type="button" className="secondary-button" onClick={() => { setShowCreationForm(true); setError(null); }}>別の部屋を作る</button>
                </div>
                <div className="created-room-list">
                  {createdRooms.map((room, index) => (
                    <article key={room.code}>
                      <span>{index + 1}班</span>
                      <div><small>{room.title}</small><b>{room.code}</b><em>最大 {room.capacity}人</em></div>
                      <div className="created-room-buttons">
                        <button type="button" onClick={() => void copyRoomCode(room.code)}>{copiedRoom === room.code ? "✓ コピー済み" : "コードをコピー"}</button>
                        <button type="button" onClick={() => onEnterRoom({ code: room.code, token: room.teacherToken, mode: "teacher" })}>先生として開く →</button>
                      </div>
                    </article>
                  ))}
                </div>
                <details className="batch-dns"><summary>作成時のDNS記録</summary>
                  {createdRooms.map(room => <p key={room.code}>{room.title}　{room.learningTarget.hostname} → {room.learningTarget.ipv4Addresses.join("、")}</p>)}
                </details>
              </section>
            ) : (
              <>
                {createdRooms.length > 0 && <button type="button" className="previous-room-list" disabled={busy} onClick={() => { setShowCreationForm(false); setError(null); }}>← 前回作成した{createdRooms.length}部屋の一覧へ戻る</button>}
                <label>
                  授業名
                  <input
                    maxLength={80}
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    required
                  />
                </label>
                <label>
                  調べるページのURL
                  <input
                    type="url"
                    inputMode="url"
                    maxLength={2048}
                    placeholder={DEFAULT_TARGET_URL}
                    value={targetUrl}
                    onChange={(event) => setTargetUrl(event.target.value)}
                    required
                  />
                  <small>https:// から始まる公開ページを指定します。作成時にサイト名をDNSに問い合わせます。</small>
                </label>
                <div className="batch-options">
                  <label>
                    作る部屋数
                    <select value={roomCount} onChange={(event) => setRoomCount(Number(event.target.value))}>
                      {Array.from({ length: MAX_CLASSROOM_BATCH_SIZE }, (_, index) => index + 1).map((value) => <option key={value} value={value}>{value}部屋</option>)}
                    </select>
                  </label>
                  <label>
                    1班の人数上限
                    <select value={capacity} onChange={(event) => setCapacity(Number(event.target.value))}>
                      {Array.from({ length: MAX_CLASSROOM_GROUP_SIZE - MIN_CLASSROOM_GROUP_SIZE + 1 }, (_, index) => index + MIN_CLASSROOM_GROUP_SIZE).map((value) => <option key={value} value={value}>最大 {value}人</option>)}
                    </select>
                  </label>
                </div>
                <p className="batch-size dit-numbers">{roomCount}部屋 × 最大{capacity}人 <b>生徒は計{roomCount * capacity}人まで</b></p>
              </>
            )}

            {error && <div className="form-error" role="alert">{error}</div>}
            {!showingCreatedRooms && <button className={`${mode === "join" && previousSeat ? "secondary-button" : "primary-button"} entry-submit`} disabled={busy}>
              {busy ? mode === "create" ? `${createProgress} / ${roomCount}部屋を作成中…` : mode === "solo" ? "DNSを確認して学習を準備しています…" : "接続しています…" : mode === "join" ? previousSeat ? "別の参加者として新しく登録" : "この部屋に参加する" : mode === "quiz" ? "知識確認の部屋を１つ作る" : mode === "solo" ? "このURLでひとり学習を始める" : `${roomCount}部屋を一括作成する`}
            </button>}
            <p className="privacy-note">{mode === "create" ? "部屋の有効期限は作成から30日間です。" : mode === "solo" ? "表示名には班名や番号などを使いましょう。" : "表示名・班・回答は保存されます。個人情報は入力しないでください。"}</p>
          </form>
        </div>
        {showingCreatedRooms ? <aside className="batch-instructions">
          <h2>班への案内</h2>
          <p>「授業に参加」で自分の班の6文字のコードと表示名を入力します。通信実験では班番号は不要です。</p>
          <h3>次の班に移るとき</h3>
          <p>退出後、このブラウザの「先生用」で別の班を開けます。先生の入室情報はこのブラウザに保存されます。</p>
        </aside> : <DeviceGuide />}
      </section>

      <footer className="landing-footer">
        通信実験の開始時にサイト名をDNSに問い合わせ、ページの取得は教材内で再現します。
        <div>Created by Dit-Lab,(Daiki ITO)</div>
      </footer>
    </main>
  );
}
