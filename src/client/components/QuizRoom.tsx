import { useEffect, useState } from "react";
import { LabFooter, LabHeader } from "./LabChrome";

import {
  QUIZ_AREAS,
  QUIZ_QUESTIONS,
  accuracy,
  findQuestion,
  groupLabel,
  type QuizAreaScore,
  type QuizGroupScore,
  type QuizQuestion,
} from "../../shared/quiz";
import type { ClientAction, RoomSnapshot } from "../../shared/types";
import type { ConnectionStatus } from "../useRoom";
import { downloadRoomExport } from "../api";
import type { AppSession } from "../session";
import { GroupSelector } from "./GroupSelector";

interface QuizRoomProps {
  snapshot: RoomSnapshot;
  connectionStatus: ConnectionStatus;
  error: string | null;
  busy: boolean;
  act: (action: ClientAction) => Promise<void>;
  dismissError: () => void;
  onLeave: () => void;
  session: AppSession;
}

function rateLabel(score: { answered: number; correct: number }): string {
  const value = accuracy(score);
  return value === null ? "未回答" : `${Math.round(value * 100)}%`;
}

function questionLabel(id: string): string {
  const index = QUIZ_QUESTIONS.findIndex((question) => question.id === id);
  return index === -1 ? id : `問${index + 1}`;
}

function AreaScores({ scores, personal = false }: { scores: QuizAreaScore[]; personal?: boolean }) {
  return <div className="quiz-area-scores">
    {QUIZ_AREAS.map((area) => {
      const score = scores.find((item) => item.area === area.id) ?? { answered: 0, correct: 0 };
      return <div key={area.id}>
        <span>{area.label}</span>
        <strong>{rateLabel(score)}</strong>
        <small>{score.answered > 0 ? `${score.correct}問正解 / ${score.answered}問回答` : "まだ回答がありません"}{personal ? `・残り${Math.max(0, QUIZ_QUESTIONS.filter((question) => question.area === area.id).length - score.answered)}問` : ""}</small>
      </div>;
    })}
  </div>;
}

function QuestionExplanation({ question }: { question: QuizQuestion }) {
  return <div className="quiz-explanation">
    <p><b>正解</b>{question.choices[question.answerIndex]}</p>
    <p><b>解説</b>{question.explanation}</p>
    <p className="quiz-stumble"><b>生徒がつまずきやすい点</b>{question.stumble}</p>
    {question.sources?.length ? <p className="quiz-sources"><b>参考資料</b>{question.sources.map((url, index) => <a key={url} href={url} target="_blank" rel="noreferrer">資料{index + 1}（別タブ）</a>)}</p> : null}
  </div>;
}

function SplitQuestions({ score }: { score: QuizGroupScore }) {
  return <div className="quiz-split-questions">
    <h3>班の中で正誤が分かれた設問</h3>
    {score.splitQuestionIds.length === 0
      ? <p className="quiz-muted">今のところ該当する設問はありません。全員が正解しているという意味ではありません。</p>
      : score.splitQuestionIds.map((id) => {
        const question = findQuestion(id);
        return question ? <details key={id}><summary>{questionLabel(id)}　{question.prompt}</summary><QuestionExplanation question={question} /></details> : null;
      })}
    <p className="quiz-muted">答えだけでなく、どのように考えたかを班で説明し合ってください。</p>
  </div>;
}

function GroupScores({ snapshot }: { snapshot: RoomSnapshot }) {
  const groups = Array.from(new Set([1, 2, 3, 4, 5, 6, 7, ...snapshot.room.participants.map((person) => person.group), ...snapshot.groupQuizScores.map((score) => score.group)]))
    .filter((group) => group > 0).sort((a, b) => a - b);
  return <section className="quiz-section">
    <div className="quiz-section-heading"><h2>班ごとの結果</h2><p>正答率は回答済みの問題で計算しています。</p></div>
    <div className="quiz-table-scroll" role="region" aria-label="班別の回答状況と領域別正答率" tabIndex={0}>
      <table className="quiz-table quiz-group-table"><caption>回答件数は、班員の回答を合計した数です。未回答は不正解に含めません。</caption>
        <thead><tr><th scope="col">班</th><th scope="col">回答者<br />/ 入室者</th><th scope="col">回答件数</th><th scope="col">正答率</th>{QUIZ_AREAS.map((area) => <th scope="col" key={area.id}>{area.label}</th>)}</tr></thead>
        <tbody>{groups.map((group) => {
          const score = snapshot.groupQuizScores.find((item) => item.group === group);
          const members = snapshot.room.participants.filter((person) => person.group === group).length;
          return <tr key={group} className={snapshot.viewer.group === group ? "quiz-my-group" : ""}>
            <th scope="row">{groupLabel(group)}{snapshot.viewer.group === group ? <small>自分の班</small> : null}</th>
            <td>{score?.participants ?? 0} / {members}人</td><td>{score?.answered ?? 0}件</td><td><strong>{score ? rateLabel(score) : "未回答"}</strong></td>
            {QUIZ_AREAS.map((area) => {
              const result = score?.byArea.find((item) => item.area === area.id);
              return <td key={area.id}>{result ? rateLabel(result) : "未回答"}{result && result.answered > 0 ? <small>{result.correct} / {result.answered}件</small> : null}</td>;
            })}
          </tr>;
        })}</tbody>
      </table>
    </div>
    <p className="quiz-muted">班を変更した場合も、それまでの回答は回答時の班に残ります。そのため、回答者数と現在の入室者数が一致しないことがあります。</p>
  </section>;
}

function ParticipantQuiz({ snapshot, busy, act }: Pick<QuizRoomProps, "snapshot" | "busy" | "act">) {
  const questions = snapshot.room.quiz.questionIds.map(findQuestion).filter((question): question is QuizQuestion => Boolean(question));
  const answers = snapshot.myQuizAnswers;
  const score = snapshot.myQuizScore;
  const [questionId, setQuestionId] = useState<string | null>(() => questions.find((question) => !answers.some((answer) => answer.questionId === question.id))?.id ?? null);
  const [selection, setSelection] = useState<number | null>(null);
  const [showAreaProgress, setShowAreaProgress] = useState(false);
  const question = questions.find((item) => item.id === questionId);
  const answer = answers.find((item) => item.questionId === questionId);
  const index = questions.findIndex((item) => item.id === questionId);
  const nextQuestion = questions[index + 1];
  const nextUnanswered = questions.find((item) => !answers.some((response) => response.questionId === item.id));
  const [group, setGroup] = useState(snapshot.viewer.group ?? 0);
  const finished = snapshot.room.quiz.status === "finished";
  const answered = score?.answered ?? answers.length;

  useEffect(() => {
    if (snapshot.room.quiz.status === "idle") return;
    const heading = document.getElementById("quiz-question-heading");
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView({ block: "nearest" });
  }, [questionId, snapshot.room.quiz.status]);

  const openQuestion = (id: string | null) => {
    setQuestionId(id);
    setSelection(null);
  };
  const submitAnswer = async () => {
    if (!question || selection === null) return;
    try { await act({ type: "ANSWER_QUIZ", questionId: question.id, choiceIndex: selection }); } catch { /* The room-level error keeps the choice visible for a retry. */ }
  };

  return <>
    <section className="quiz-participant-meta">
      <div><b>{snapshot.viewer.displayName}</b><span>{groupLabel(snapshot.viewer.group ?? 0)}</span></div>
      <details><summary>班を変更する</summary><div className="quiz-group-change"><GroupSelector value={group} onChange={setGroup} label="変更先の班" disabled={busy} /><button className="quiz-button secondary" disabled={busy || group === 0 || group === snapshot.viewer.group} onClick={() => void act({ type: "SET_GROUP", group }).catch(() => undefined)}>班を変更</button></div><p>変更前の回答は、元の班の記録に残ります。</p></details>
    </section>
    {snapshot.viewer.group === 0 ? <p className="quiz-notice">班が選ばれていません。「班を変更する」から座席表の班を選んでください。班を選ぶまで回答は始められません。</p> : null}
    {snapshot.room.quiz.status === "idle" ? <section className="quiz-waiting">
      <p className="quiz-eyebrow">入室できました</p><h2>講師が開始するまでお待ちください。</h2>
      <p>{QUIZ_AREAS.length}領域・{questions.length}問に、一人で回答します。回答を確定すると、解説と生徒のつまずきやすい点が表示されます。</p>
      <p>初回の回答で集計します。答え直しはできませんが、解説は後から見直せます。</p>
      <ol className="quiz-area-overview">{QUIZ_AREAS.map((area) => <li key={area.id}>{area.label}<span>{questions.filter((question) => question.area === area.id).length}問</span></li>)}</ol>
    </section> : <>
      <button className="quiz-progress-toggle" aria-expanded={showAreaProgress} aria-controls="quiz-area-progress" onClick={() => setShowAreaProgress((current) => !current)}>{answered} / {questions.length}問回答済み　{showAreaProgress ? "領域別の進捗を閉じる" : "領域別の進捗を見る"}</button>
      <nav id="quiz-area-progress" className={`quiz-area-progress ${QUIZ_AREAS.length > 6 ? "many-areas" : ""} ${showAreaProgress ? "mobile-open" : ""}`} aria-label="領域ごとの回答状況">{QUIZ_AREAS.map((area) => {
        const count = score?.byArea.find((item) => item.area === area.id)?.answered ?? 0;
        const total = questions.filter((question) => question.area === area.id).length;
        return <div key={area.id} aria-current={question?.area === area.id ? "step" : undefined} className={question?.area === area.id ? "current" : ""}><span>{area.label}</span><b>{count} / {total}問</b><progress value={count} max={Math.max(1, total)} aria-label={`${area.label}の回答済み問題数`} /></div>;
      })}</nav>
      <div className="quiz-study-layout">
        <section className="quiz-question-panel" aria-labelledby="quiz-question-heading">
          {finished ? <p className="quiz-notice">回答の受付は終了しました。結果と解説を確認してください。</p> : null}
          {question && (!finished || answer) ? <>
            <div className="quiz-question-meta"><span>{QUIZ_AREAS.find((area) => area.id === question.area)?.label}</span><b>問{index + 1} / {questions.length}</b></div>
            <h2 id="quiz-question-heading" tabIndex={-1}>{question.prompt}</h2>
            <fieldset className="quiz-choices" disabled={busy || Boolean(answer) || finished || snapshot.viewer.group === 0}>
              <legend className="quiz-sr-only">正しいと思う選択肢を一つ選んでください</legend>
              {question.choices.map((choice, choiceIndex) => <label key={choiceIndex} className={`${(answer?.choiceIndex ?? selection) === choiceIndex ? "selected" : ""} ${answer && question.answerIndex === choiceIndex ? "correct" : ""}`}>
                <input type="radio" name={`answer-${question.id}`} checked={(answer?.choiceIndex ?? selection) === choiceIndex} onChange={() => setSelection(choiceIndex)} />
                <span className="quiz-choice-letter">{String.fromCharCode(65 + choiceIndex)}</span><span>{choice}</span>
                {answer && question.answerIndex === choiceIndex ? <b className="quiz-choice-state">正解</b> : null}
                {answer?.choiceIndex === choiceIndex ? <small className="quiz-choice-state">あなたの回答</small> : null}
              </label>)}
            </fieldset>
            {!answer ? <div className="quiz-answer-action"><button className="quiz-button" disabled={busy || selection === null || finished || snapshot.viewer.group === 0} onClick={() => void submitAnswer()}>{busy ? "回答を保存しています…" : "回答を確定する"}</button><p>確定した回答は変更できません。</p></div> : <div className="quiz-feedback" aria-live="polite">
              <p className={`quiz-answer-result ${answer.correct ? "correct" : "incorrect"}`}><strong>{answer.correct ? "正解です。" : "解説を確認しましょう。"}</strong><span>回答をサーバーに保存しました。</span></p>
              <QuestionExplanation question={question} />
              <div className="quiz-question-actions">
                {nextQuestion ? <button className="quiz-button" onClick={() => openQuestion(nextQuestion.id)}>次の問題へ</button> : <button className="quiz-button" onClick={() => openQuestion(null)}>自分の結果を見る</button>}
                <button className="quiz-button secondary" onClick={() => openQuestion(null)}>結果・解説の一覧</button>
              </div>
            </div>}
          </> : <div className="quiz-completion">
            <p className="quiz-eyebrow">{answered === questions.length ? `全${questions.length}問の確認が終わりました` : "ここまでの結果"}</p><h2 id="quiz-question-heading" tabIndex={-1}>次は、生徒にどう教えるかを考えます。</h2>
            <p>説明しにくかった内容を見直し、Webアプリと授業スライドで扱う領域を一つ選んでください。点数が低かった領域に限らず、生徒に確かめさせたい内容から選べます。</p>
            {!finished && nextUnanswered ? <button className="quiz-button" onClick={() => openQuestion(nextUnanswered.id)}>未回答の問題へ戻る</button> : null}
            <div className="quiz-review-list">{questions.map((item) => {
              const response = answers.find((a) => a.questionId === item.id);
              return <details key={item.id}><summary><b>{questionLabel(item.id)}</b><span>{item.prompt}</span><small>{response ? response.correct ? "正解" : "要確認" : "未回答"}</small></summary>{response ? <p>あなたの回答：{item.choices[response.choiceIndex]}</p> : null}{response || finished ? <QuestionExplanation question={item} /> : <p>まず回答してから、解説を確認してください。</p>}</details>;
            })}</div>
          </div>}
        </section>
        <aside className="quiz-personal-score" aria-label="あなたの回答状況">
          <h2>あなたの結果</h2><p className="quiz-score-number"><strong>{score?.correct ?? 0}</strong>問正解 / {answered}問回答</p>
          <p>全{questions.length}問中、残り{Math.max(0, questions.length - answered)}問</p>
          <p>回答済みの正答率 <b>{score ? rateLabel(score) : "未回答"}</b></p>
          <AreaScores scores={score?.byArea ?? []} personal />
          <button className="quiz-button secondary" onClick={() => openQuestion(null)}>結果・解説の一覧</button>
        </aside>
      </div>
      {snapshot.myGroupQuizScore ? <section className="quiz-section"><h2>{groupLabel(snapshot.viewer.group ?? 0)}で確認すること</h2><SplitQuestions score={snapshot.myGroupQuizScore} /></section> : null}
      <GroupScores snapshot={snapshot} />
    </>}
  </>;
}

function TeacherQuiz({ snapshot, busy, act, session }: Pick<QuizRoomProps, "snapshot" | "busy" | "act" | "session">) {
  const scoreboard = snapshot.quizScoreboard ?? [];
  const [showNames, setShowNames] = useState(false);
  const [copied, setCopied] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const exportRecord = async () => {
    setExportError(null);
    try { await downloadRoomExport(session.code, session.token); } catch (error) { setExportError(error instanceof Error ? error.message : "記録を保存できませんでした。"); }
  };
  const totals = scoreboard.reduce((result, score) => ({ answered: result.answered + score.answered, correct: result.correct + score.correct }), { answered: 0, correct: 0 });
  const byArea = QUIZ_AREAS.map((area) => scoreboard.reduce((result, score) => {
    const item = score.byArea.find((value) => value.area === area.id);
    return { area: area.id, answered: result.answered + (item?.answered ?? 0), correct: result.correct + (item?.correct ?? 0) };
  }, { area: area.id, answered: 0, correct: 0 }));
  const quiz = snapshot.room.quiz;
  const complete = scoreboard.filter((score) => score.answered === quiz.questionIds.length).length;
  const stats = snapshot.quizQuestionStats ?? [];
  const split = stats.filter((item) => item.correct > 0 && item.correct < item.answered);
  const copyJoinUrl = async () => {
    const url = new URL(window.location.origin);
    url.searchParams.set("room", snapshot.room.code);
    try { await navigator.clipboard.writeText(url.toString()); setCopied(true); } catch { setCopied(false); }
  };
  const confirmAction = (action: ClientAction, message?: string) => {
    if (!message || window.confirm(message)) void act(action).catch(() => undefined);
  };
  return <>
    <section className="quiz-teacher-controls">
      <div><p className="quiz-eyebrow">講師用</p><h2>{quiz.status === "idle" ? "参加者の班を確認して、開始します。" : quiz.status === "running" ? "回答を受け付けています。" : "回答の受付を終了しました。"}</h2><p>{QUIZ_AREAS.length}領域・{quiz.questionIds.length}問。受講者は自分のペースで回答し、その場で解説を確認します。</p></div>
      <div className="quiz-control-buttons">
        {quiz.status === "idle" ? <button className="quiz-button" disabled={busy} onClick={() => confirmAction({ type: "START_QUIZ" })}>{quiz.questionIds.length}問の回答を開始</button> : quiz.status === "running" ? <button className="quiz-button" disabled={busy} onClick={() => confirmAction({ type: "END_QUIZ" }, "回答の受付を終了します。未回答の問題には答えられなくなります。終了しますか？")}>回答の受付を終了</button> : <button className="quiz-button secondary" disabled={busy} onClick={() => confirmAction({ type: "RESET_QUIZ" }, "この部屋の全員のクイズ回答を削除し、開始前に戻します。この操作は元に戻せません。削除しますか？")}>全回答を削除して準備し直す</button>}
        <button className="quiz-button secondary" onClick={() => void copyJoinUrl()}>{copied ? "参加用リンクをコピーしました" : "参加用リンクをコピー"}</button>
        <button className="quiz-button secondary" onClick={() => void exportRecord()}>記録をCSVで保存</button>
      </div>
    </section>
    {exportError ? <p className="quiz-notice" role="alert">{exportError}</p> : null}
    <section className="quiz-class-status" aria-label="クラス全体の進み具合">
      <div><span>入室者</span><strong>{snapshot.room.participants.length}<small> / {snapshot.room.capacity}人</small></strong></div>
      <div><span>１問以上回答</span><strong>{scoreboard.filter((score) => score.answered > 0).length}<small>人</small></strong></div>
      <div><span>全問回答済み</span><strong>{complete}<small>人</small></strong></div>
      <div><span>回答済みの正答率</span><strong>{rateLabel(totals)}</strong><small>{totals.correct}問正解 / 延べ{totals.answered}件の回答</small></div>
    </section>
    {snapshot.room.participants.some((person) => person.group === 0) ? <p className="quiz-notice">班が未選択の参加者が{snapshot.room.participants.filter((person) => person.group === 0).length}人います。各自の画面の「班を変更する」から選んでもらってください。</p> : null}
    <section className="quiz-section"><div className="quiz-section-heading"><h2>領域ごとの確認</h2><p>未回答と不正解を区別し、回答数も合わせて見ます。</p></div><AreaScores scores={byArea} /></section>
    <GroupScores snapshot={snapshot} />
    <section className="quiz-section"><div className="quiz-section-heading"><h2>クラスで正誤が分かれた設問</h2><p>正解者と不正解者が両方いる設問です。</p></div>
      {split.length === 0 ? <p>まだ該当する設問はありません。</p> : split.map((item) => {
        const question = findQuestion(item.questionId);
        return question ? <details className="quiz-question-detail" key={item.questionId}><summary><b>{questionLabel(item.questionId)}</b><span>{question.prompt}</span><small>{item.correct} / {item.answered}人正解</small></summary><ul className="quiz-choice-distribution">{question.choices.map((choice, index) => <li key={index}><span>{String.fromCharCode(65 + index)}　{choice}</span><b>{item.choiceCounts[index] ?? 0}人</b></li>)}</ul><QuestionExplanation question={question} /></details> : null;
      })}
      <details className="quiz-all-question-stats"><summary>全{quiz.questionIds.length}問の正答率を見る（全員が間違えた設問も確認）</summary><div className="quiz-table-scroll"><table className="quiz-table"><thead><tr><th>設問</th><th>問題文</th><th>正解 / 回答</th><th>正答率</th></tr></thead><tbody>{QUIZ_QUESTIONS.filter((question) => quiz.questionIds.includes(question.id)).map((question) => { const result = stats.find((item) => item.questionId === question.id); return <tr key={question.id}><th scope="row">{questionLabel(question.id)}</th><td>{question.prompt}</td><td>{result?.correct ?? 0} / {result?.answered ?? 0}人</td><td>{result ? rateLabel(result) : "未回答"}</td></tr>; })}</tbody></table></div></details>
    </section>
    <section className="quiz-section"><div className="quiz-section-heading"><h2>個人の結果</h2><p>画面を投影している場合は、表示名の公開範囲に注意してください。</p></div>
      <button className="quiz-button secondary" onClick={() => setShowNames((current) => !current)} aria-expanded={showNames}>{showNames ? "個人の結果を隠す" : "講師用の個人一覧を表示"}</button>
      {showNames ? <div className="quiz-table-scroll"><table className="quiz-table"><thead><tr><th>表示名</th><th>班</th><th>回答済み</th><th>正解数</th><th>回答済みの正答率</th>{QUIZ_AREAS.map((area) => <th key={area.id}>{area.label}</th>)}</tr></thead><tbody>{scoreboard.map((score) => <tr key={score.participantId}><th scope="row">{score.displayName}</th><td>{groupLabel(score.group)}</td><td>{score.answered} / {quiz.questionIds.length}問</td><td>{score.correct}問</td><td>{rateLabel(score)}</td>{QUIZ_AREAS.map((area) => { const item = score.byArea.find((entry) => entry.area === area.id); return <td key={area.id}>{item ? `${item.correct} / ${item.answered}問` : "未回答"}</td>; })}</tr>)}</tbody></table></div> : null}
    </section>
  </>;
}

export function QuizRoom({ snapshot, connectionStatus, error, busy, act, dismissError, onLeave, session }: QuizRoomProps) {
  return <div className="quiz-shell">
    <LabHeader title={snapshot.room.title}>
      <div className="quiz-room-code"><span>部屋コード</span><strong>{snapshot.room.code}</strong></div>
      <div className="quiz-header-actions"><span className={`quiz-connection ${connectionStatus}`}>{connectionStatus === "online" ? "接続中" : connectionStatus === "connecting" ? "接続を確認中" : "再接続中"}</span><button className="quiz-button secondary" onClick={onLeave}>退出</button></div>
    </LabHeader>
    <main className="quiz-main">
      {connectionStatus !== "online" ? <p className="quiz-notice" role="status">接続を確認しています。保存済みの回答は残っています。送信できない場合は、再接続後に同じ回答を送ってください。</p> : null}
      {error ? <div className="quiz-error" role="alert"><p>{error}</p><button className="quiz-button secondary" onClick={dismissError}>閉じる</button></div> : null}
      {snapshot.viewer.kind === "teacher" ? <TeacherQuiz snapshot={snapshot} busy={busy} act={act} session={session} /> : <ParticipantQuiz key={`${snapshot.viewer.participantId}:${snapshot.room.quiz.startedAt ?? "idle"}`} snapshot={snapshot} busy={busy} act={act} />}
    </main>
    <LabFooter>
      <p>表示名・班・回答はサーバーに保存されます。同じブラウザーで再読み込みすると、保存済みの回答を続きから確認できます。</p>
      <p>個人の点数は授業改善のための確認です。班の人数が異なるため、合計点ではなく正答率と回答数を合わせて見ます。</p>
    </LabFooter>
  </div>;
}
