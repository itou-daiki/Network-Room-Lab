import { localRooms, tabRooms } from "../roomStorage";
import { FormEvent, useState } from "react";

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
import type { LearningTarget } from "../../shared/types";
import { GroupSelector } from "./GroupSelector";

interface HomePageProps {
  onEnterRoom: (session: AppSession) => void;
}

type EntryMode = "join" | "quiz" | "solo" | "create";

interface CreatedTeacherRoom {
  code: string;
  teacherToken: string;
  title: string;
  capacity: number;
  learningTarget: LearningTarget;
  expiresAt: string;
}

const CREATED_ROOMS_STORAGE_KEY = "network-room-lab.teacher-rooms.v1";

function readCreatedTeacherRooms(): CreatedTeacherRoom[] {
  try {
    const parsed: unknown = JSON.parse(localRooms.getItem(CREATED_ROOMS_STORAGE_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is CreatedTeacherRoom => Boolean(
      item &&
      typeof item === "object" &&
      "code" in item && typeof item.code === "string" &&
      "teacherToken" in item && typeof item.teacherToken === "string" &&
      "title" in item && typeof item.title === "string" &&
      "capacity" in item && typeof item.capacity === "number" &&
      "learningTarget" in item && Boolean(item.learningTarget) && typeof item.learningTarget === "object" &&
      "url" in item.learningTarget && typeof item.learningTarget.url === "string" &&
      "hostname" in item.learningTarget && typeof item.learningTarget.hostname === "string" &&
      "ipv4Addresses" in item.learningTarget && Array.isArray(item.learningTarget.ipv4Addresses) &&
      "primaryIpv4" in item.learningTarget && typeof item.learningTarget.primaryIpv4 === "string" &&
      "expiresAt" in item && typeof item.expiresAt === "string",
    )).slice(0, MAX_CLASSROOM_BATCH_SIZE);
  } catch {
    localRooms.removeItem(CREATED_ROOMS_STORAGE_KEY);
    return [];
  }
}

const devices = [
  ["PC", "サイト名を問い合わせ、ページを要求する"],
  ["無線AP", "無線と有線の間でデータを渡す"],
  ["L2スイッチ", "宛先の機器につながる差込口へ送る"],
  ["ルータ", "宛先のIPアドレスを見て経路を選ぶ"],
  ["DNSサーバ", "サイト名に対応するIPアドレスを返す"],
  ["Webサーバ", "要求されたページのデータを返す"],
];

export function HomePage({ onEnterRoom }: HomePageProps) {
  const [mode, setMode] = useState<EntryMode>("join");
  const [previousSessions] = useState(readSessionHistory);
  const [displayName, setDisplayName] = useState("");
  const [roomCode, setRoomCode] = useState(() => new URLSearchParams(window.location.search).get("room")?.toUpperCase() ?? "");
  const [group, setGroup] = useState(0);
  const [quizCapacity, setQuizCapacity] = useState(40);
  const [title, setTitle] = useState("情報ネットワーク演習");
  const [capacity, setCapacity] = useState(6);
  const [roomCount, setRoomCount] = useState(10);
  const [targetUrl, setTargetUrl] = useState(DEFAULT_TARGET_URL);
  const [createdRooms, setCreatedRooms] = useState<CreatedTeacherRoom[]>(readCreatedTeacherRooms);
  const [showCreationForm, setShowCreationForm] = useState(false);
  const [createProgress, setCreateProgress] = useState(0);
  const [copiedRoom, setCopiedRoom] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const previousSeat = previousSessions.find((item) => item.code === roomCode && item.mode === "participant");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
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
            setCreateProgress(index + 1);
          } catch (caught) {
            if (rooms.length > 0) {
              setCreatedRooms(rooms);
              localRooms.setItem(CREATED_ROOMS_STORAGE_KEY, JSON.stringify(rooms));
              setShowCreationForm(false);
              const reason = caught instanceof Error ? caught.message : "通信エラーが発生しました。";
              throw new Error(`${rooms.length}部屋は作成できましたが、${index + 1}部屋目で停止しました。作成済みのコードは下に残しています。もう一度作る場合は「別の部屋を作る」を押してください。（${reason}）`);
            }
            throw caught;
          }
        }
        setCreatedRooms(rooms);
        localRooms.setItem(CREATED_ROOMS_STORAGE_KEY, JSON.stringify(rooms));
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
      setError(caught instanceof Error ? caught.message : "部屋へ接続できませんでした。");
    } finally {
      setBusy(false);
    }
  };

  const copyRoomCode = async (code: string) => {
    const text = code === "ALL" ? createdRooms.map((room) =>
      `${room.title}：${room.code}（生徒の参加上限${room.capacity}人）\n学習対象：${room.learningTarget.url}\n実DNS結果：${room.learningTarget.hostname} → ${room.learningTarget.ipv4Addresses.join("、")}`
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

  const showingCreatedRooms = mode === "create" && createdRooms.length > 0 && !showCreationForm;

  return (
    <main className="landing-shell">
      <header className="landing-nav">
        <div>
          <h1>Network Room Lab</h1>
          <p>通信実験と知識確認（{QUIZ_AREAS.length}領域・{QUIZ_QUESTIONS.length}問）</p>
        </div>
        <a className="dit-link" href="https://dit-lab.jp/" target="_blank" rel="noopener noreferrer">
          <img src="/dit-lab.png" alt="DIT-Lab" />
        </a>
      </header>

      <section className="entry-layout">
        <div>
          <div className="entry-tabs" role="tablist" aria-label="参加方法">
            {(["join", "solo", "quiz", "create"] as const).map((tab) => (
              <button
                type="button"
                role="tab"
                key={tab}
                disabled={busy}
                aria-selected={mode === tab}
                onClick={() => { setMode(tab); setError(null); }}
              >
                {{ join: "授業に参加", solo: "ひとりで学ぶ", quiz: "知識確認を作成", create: "通信実験を作成" }[tab]}
              </button>
            ))}
          </div>

          <form onSubmit={submit} className="entry-form">
            {previousSessions.length > 0 ? <details className="quiz-resume-rooms"><summary>前回の部屋を再開する</summary><p>同じ記録で再開できます。再び名前を入力して入室すると、別の参加者として登録されます。</p>{previousSessions.map((session) => <button type="button" key={`${session.code}:${session.mode}`} onClick={() => onEnterRoom(session)}><b>{session.code}</b>　{session.mode === "teacher" ? "講師として再開" : "自分の回答から再開"}</button>)}<small>このブラウザーにのみ保存した入室情報を使います。共有端末では他の人に使わせないでください。</small></details> : null}
            <div className="entry-heading">
              <div>
                <h2>{mode === "join" ? "授業の部屋に入る" : mode === "quiz" ? "全員で使う知識確認の部屋を作る" : mode === "solo" ? "自分のペースで始める" : showingCreatedRooms ? `${createdRooms.length}部屋を作成しました` : "班ごとの部屋を一括で作る"}</h2>
                <p>{mode === "join" ? "6文字の部屋コードと表示名を入力します。知識確認に参加するときは班も選びます。" : mode === "quiz" ? "講師用です。全員が一つの部屋に入り、参加時に自分の班を選びます。" : mode === "solo" ? "表示したいWebページを自分で選び、ページが表示されるまでの6つの機器の仕事を順番に体験します。" : showingCreatedRooms ? "班ごとに部屋コードを伝えます。先生は一覧から各部屋へ入れます。" : "1回の操作で1〜10部屋を作れます。各部屋は2〜6人の班で利用できます。"}</p>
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
                    maxLength={6}
                    placeholder="A7K9QP"
                    value={roomCode}
                    onChange={(event) => setRoomCode(event.target.value.normalize("NFKC").toUpperCase().replace(/[^A-Z2-9]/g, ""))}
                    required
                  />
                </label>
                {previousSeat && <button className="secondary-button resume-seat" type="button" disabled={busy}
                  onClick={() => onEnterRoom(previousSeat)}>{roomCode} に前の担当・記録で再入室</button>}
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
                  <small>ニックネームで参加できます。実名は不要です。</small>
                </label>
                <GroupSelector label="あなたの班（知識確認のときだけ選択）" value={group} onChange={setGroup} disabled={busy} />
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
                    autoComplete="name"
                    maxLength={32}
                    placeholder="例：やまなし"
                    value={displayName}
                    onChange={(event) => setDisplayName(event.target.value)}
                    required
                  />
                </label>
                <label>
                  学習のゴールにするWebページのURL
                  <input
                    type="url"
                    inputMode="url"
                    maxLength={2048}
                    placeholder={DEFAULT_TARGET_URL}
                    value={targetUrl}
                    onChange={(event) => setTargetUrl(event.target.value)}
                    required
                  />
                  <small>例として、https:// から始まる、ログインせずに見られるページを選びます。開始時にWebサイト名を実際にDNSへ問い合わせ、返ってきたIPv4アドレスを教材の通信先として使います。</small>
                </label>
                <div className="room-batch-summary solo-target-summary">
                  <span>今回表示したいページ</span>
                  <b>{targetUrl || "URLを入力してください"}</b>
                  <small>ページの内容そのものではなく、このURLへ通信するときの機器の仕事を体験します。</small>
                </div>
              </>
            ) : showingCreatedRooms ? (
              <section className="created-rooms" aria-label="作成した授業部屋">
                <div className="created-rooms-guide" role="status">
                  <span>✓</span>
                  <div><b>参加者には6文字の部屋コードだけを伝えます</b><p>先生用の情報は、このブラウザーだけに保存しています。下の「先生として開く」から各班の進み具合を確認できます。</p></div>
                </div>
                <div className="created-rooms-actions">
                  <button type="button" className="primary-button" onClick={() => void copyRoomCode("ALL")}>{copiedRoom === "ALL" ? "✓ コピーしました" : "全部屋のコードをまとめてコピー"}</button>
                  <button type="button" className="secondary-button" onClick={() => { setShowCreationForm(true); setError(null); }}>別の部屋を作る</button>
                </div>
                <div className="created-room-list">
                  {createdRooms.map((room, index) => (
                    <article key={room.code}>
                      <span>{index + 1}班</span>
                      <div><small>{room.title}</small><b>{room.code}</b><em>生徒は最大 {room.capacity}人</em><small className="created-room-target">学習対象：{room.learningTarget.url}</small><small className="created-room-dns">実DNS結果：{room.learningTarget.hostname} → <strong>{room.learningTarget.ipv4Addresses.join("、")}</strong></small></div>
                      <div className="created-room-buttons">
                        <button type="button" onClick={() => void copyRoomCode(room.code)}>{copiedRoom === room.code ? "✓ コピー済み" : "コードをコピー"}</button>
                        <button type="button" onClick={() => onEnterRoom({ code: room.code, token: room.teacherToken, mode: "teacher" })}>先生として開く →</button>
                      </div>
                    </article>
                  ))}
                </div>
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
                  学習のゴールにするWebページのURL
                  <input
                    type="url"
                    inputMode="url"
                    maxLength={2048}
                    placeholder={DEFAULT_TARGET_URL}
                    value={targetUrl}
                    onChange={(event) => setTargetUrl(event.target.value)}
                    required
                  />
                  <small>https:// から始まる、ログイン不要で閲覧できるページを指定します。部屋の作成時にホスト名を実際にDNSへ問い合わせ、返ったIPv4アドレスを教材へ反映します。</small>
                </label>
                <label>
                  作る部屋数
                  <select value={roomCount} onChange={(event) => setRoomCount(Number(event.target.value))}>
                    {Array.from({ length: MAX_CLASSROOM_BATCH_SIZE }, (_, index) => index + 1).map((value) => <option key={value} value={value}>{value}部屋</option>)}
                  </select>
                  <small>例：10班なら10部屋を選びます。</small>
                </label>
                <label>
                  1部屋に参加できる生徒の上限
                  <select value={capacity} onChange={(event) => setCapacity(Number(event.target.value))}>
                    {Array.from({ length: MAX_CLASSROOM_GROUP_SIZE - MIN_CLASSROOM_GROUP_SIZE + 1 }, (_, index) => index + MIN_CLASSROOM_GROUP_SIZE).map((value) => <option key={value} value={value}>最大 {value}人</option>)}
                  </select>
                  <small>2〜5人の班では、担当者がいない機器の操作を班全員で行います。</small>
                </label>
                <div className="room-batch-summary"><span>作成予定</span><b>{roomCount}部屋 × 1部屋最大{capacity}人</b><small>生徒は全体で最大{roomCount * capacity}人まで参加できます（先生は含みません）</small><small>各部屋の学習対象：{targetUrl || "URLを入力してください"}</small></div>
              </>
            )}

            {error && <div className="form-error" role="alert">{error}</div>}
            {!showingCreatedRooms && <button className="primary-button entry-submit" disabled={busy}>
              {busy ? mode === "create" ? `${createProgress} / ${roomCount}部屋を作成中…` : mode === "solo" ? "DNSを確認して学習を準備しています…" : "接続しています…" : mode === "join" ? previousSeat ? "別の参加者として新しく登録" : "この部屋に参加する" : mode === "quiz" ? "知識確認の部屋を１つ作る" : mode === "solo" ? "このURLでひとり学習を始める" : `${roomCount}部屋を一括作成する`}
            </button>}
            <p className="privacy-note">{mode === "create" ? "部屋の有効期限は作成から30日間です。" : mode === "solo" ? "表示名には班名や番号などを使いましょう。" : "表示名・班・回答はサーバーに保存されます。知識確認では講師が個人の結果を確認でき、参加者には班の集計が表示されます。個人情報は入力しないでください。"}</p>
          </form>
        </div>
        <aside className="device-guide">
          <h2>通信を支える6つの機器</h2>
          <p>PCから、まずDNSサーバにIPアドレスを問い合わせます。次に、そのアドレスを使ってWebサーバにページを要求します。</p>
          <dl>
            {devices.map(([device, task]) => (
              <div key={device}><dt>{device}</dt><dd>{task}</dd></div>
            ))}
          </dl>
        </aside>
      </section>

      <footer className="landing-footer">
        通信実験の部屋の作成時にホスト名をDNSへ問い合わせます。Webページ本体の通信は教材内で再現します。
        <div>Created by Dit-Lab,(Daiki ITO)</div>
      </footer>
    </main>
  );
}
