"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { isGameReview, type PublicPost, type Review, type ReviewTool } from "./tools/hypothesis-maker/Reviews";
import { ReviewRating } from "./tools/hypothesis-maker/ToolGuide";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "";
const input = "mt-1 block w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-base text-zinc-100 placeholder:text-zinc-500 focus:border-violet-400";
const stages = {
  ko: ["학부생", "석사과정", "박사과정", "박사"],
  en: ["Undergrad", "Master's", "Ph.D. student", "Ph.D."],
};

export const toolNames: Record<ReviewTool, string> = {
  handbook: "Research Starter Kit", hypotheses: "Hypothesis Maker", "surgery-trainer": "Lab Simulator", "confocal-lab": "Confocal Lab",
};
export type Editor = { action: "create" } | { action: "edit" | "delete"; post: PublicPost & Partial<Review> };

export function postError(code: number, ko: boolean) {
  switch (code) {
    case 400: return ko ? "공개할 내용에 API 키 등 민감한 정보가 포함되지 않았는지 확인해 주세요." : "Check your public text for API keys and other private information.";
    case 403: return ko ? "비밀번호가 맞지 않습니다. 작성할 때 설정한 비밀번호를 입력해 주세요." : "Incorrect password. Enter the password you set for this post.";
    case 404: return ko ? "이 글을 찾을 수 없습니다. 목록을 새로고침해 주세요." : "This post no longer exists. Refresh the list.";
    case 413: case 422: return ko ? "입력한 내용과 비밀번호 길이를 확인해 주세요." : "Check the text and password length.";
    case 429: return ko ? "요청이 많아요. 잠시 기다린 뒤 다시 시도해 주세요." : "Too many attempts. Wait a moment and try again.";
    default: return ko ? "저장 여부를 확인하지 못했어요. 다시 등록하기 전에 목록을 확인해 주세요." : "We couldn't confirm the change. Check the list before trying again.";
  }
}

type Props = {
  locale: "ko" | "en";
  editor: Editor;
  onClose: () => void;
  onSaved: (id: string, post?: PublicPost & Partial<Review>) => void;
  tool?: ReviewTool;
};

export default function PostDialog({ locale, tool, editor, onClose, onSaved }: Props) {
  const ko = locale === "ko";
  const deleting = editor.action === "delete";
  const current = editor.action === "create" ? undefined : editor.post;
  const optional = !!tool && !current;
  const game = isGameReview(tool);
  const dialog = useRef<HTMLDialogElement>(null);
  const [stars, setStars] = useState(current?.stars ?? 0);
  const [comment, setComment] = useState(current?.comment || "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const title = deleting ? (ko ? "글 삭제" : "Delete post") : current ? (ko ? "글 수정" : "Edit post")
    : game ? (ko ? "게임 후기 남기기" : "Review the game")
    : tool ? (ko ? "후기 남기기" : "Write a review") : (ko ? "글 남기기" : "Sign the guestbook");

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const value = (name: string) => String(fields.get(name) || "");
    const password = value("password");
    if ((!optional || password) && (password.trim() === "" || Array.from(password).length < 8)) {
      setError(ko ? "비밀번호는 공백만으로 구성할 수 없으며 8자 이상이어야 합니다." : "Use at least 8 characters, including a non-space character.");
      return;
    }
    const body = deleting ? { password } : {
      name: value("name").trim(), comment: comment.trim(), password,
      ...(tool && { tool, stars }),
      ...(tool && !game && { field: value("field").trim(), position: value("position") }),
    };
    const path = current ? `/${current.id}/${editor.action}` : "";
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`${API_URL}/api/${tool ? "reviews" : "guestbook"}${path}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      if (!res.ok) {
        if (res.status === 403) (form.elements.namedItem("password") as HTMLInputElement).value = "";
        setError(postError(res.status, ko));
        return;
      }
      const result = await res.json();
      if (!result.ok || (!deleting && (!result.post?.id || (tool && result.post.tool !== tool)))) throw new Error();
      onSaved(current?.id || result.post.id, deleting ? undefined : result.post);
    } catch {
      setError(postError(0, ko));
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="post-title" onCancel={e => { e.preventDefault(); if (!busy) onClose(); }}
      className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto overscroll-contain rounded-2xl border border-zinc-700 bg-zinc-900 p-0 text-zinc-100 shadow-2xl backdrop:bg-black/75">
      <form method="post" autoComplete="off" onSubmit={submit} className="p-5 sm:p-6">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-violet-300">{tool ? toolNames[tool] : ko ? "방명록" : "Guestbook"}</p>
            <h3 id="post-title" className="mt-1 text-xl font-semibold">{title}</h3>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label={ko ? "닫기" : "Close"}
            className="grid size-10 place-items-center rounded-lg text-2xl text-zinc-300 hover:bg-zinc-800">×</button>
        </div>
        <fieldset disabled={busy} className="min-w-0 space-y-4 text-sm text-zinc-300">
          {deleting ? (
            <>
              <p>{ko ? "이 글을 삭제하면 되돌릴 수 없어요." : "This will permanently delete the post."}</p>
              <p className="line-clamp-3 rounded-lg bg-zinc-950 p-3 [overflow-wrap:anywhere]">{current?.comment || current?.name || (ko ? "별점 후기" : "Rating")}</p>
            </>
          ) : (
            <>
              <p className="break-keep leading-relaxed text-zinc-400">
                {game ? (ko ? "공개되는 후기예요. 개인정보는 적지 마세요." : "Reviews are public. Leave out personal information.")
                  : (ko ? "누구나 볼 수 있어요. 연락처나 API 키는 적지 마세요." : "Anyone can read this. Leave out contact details and API keys.")}
                {tool && !game && (ko ? " 닉네임은 도구 배경에도 표시돼요." : " Your nickname may also appear in the tool’s background.")}
              </p>
              {tool && <ReviewRating locale={locale} title={ko ? "별점" : "Rating"} value={stars} onChange={setStars} />}
              <label className="block">
                {game ? (ko ? "플레이 소감" : "Your review") : tool ? (ko ? "사용 후기" : "Review") : (ko ? "남길 말" : "Message")}
                <textarea name="comment" maxLength={2000} required={!tool} rows={4} className={input}
                  value={comment} onChange={e => setComment(e.target.value)}
                  placeholder={game ? (ko ? "어떤 장면이 재밌었나요? 조작이 불편했던 곳도 알려 주세요." : "What was fun? Were any controls tricky to use?")
                    : tool ? (ko ? "어떤 점이 도움이 됐나요? 아쉬운 점도 좋아요." : "What worked well? What could be better?")
                    : (ko ? "가벼운 인사나 아이디어를 남겨 주세요." : "Say hello or share an idea.")} />
                <span className="mt-1 flex justify-between gap-3 text-xs text-zinc-400">
                  <span>{tool && (ko ? "별점과 후기 중 하나만 남겨도 돼요." : "A rating or a written review is enough.")}</span>
                  <span>{comment.length} / 2000</span>
                </span>
              </label>
              <label className="block">{ko ? "닉네임 (선택)" : "Nickname (optional)"}
                <input name="name" defaultValue={current?.name} maxLength={60} className={input} placeholder={ko ? "익명" : "Anonymous"} />
              </label>
              {tool && !game && (
                <details open={!!(current?.field || current?.position)}>
                  <summary className="cursor-pointer py-1 text-violet-200">{ko ? "연구 분야와 학업 단계 (선택)" : "Research field and academic stage (optional)"}</summary>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <label>{ko ? "연구 분야" : "Research field"}
                      <input name="field" defaultValue={current?.field} maxLength={200} className={input} />
                    </label>
                    <label>{ko ? "학업 단계" : "Academic stage"}
                      <select name="position" className={input} defaultValue={current?.position || ""}>
                        <option value="">{ko ? "선택 안 함" : "Not specified"}</option>
                        {[...new Set([...stages[locale], ...(current?.position ? [current.position] : [])])].map(stage =>
                          <option key={stage} value={stage}>{stage}</option>)}
                      </select>
                    </label>
                  </div>
                </details>
              )}
            </>
          )}
          <label className="block">
            {current ? (ko ? "작성할 때 설정한 비밀번호" : "Post password") : (ko ? "수정·삭제용 비밀번호" : "Password to edit or delete")}
            {optional && (ko ? " (선택)" : " (optional)")}
            <input className={input} type="password" name="password" autoComplete={current ? "off" : "new-password"}
              minLength={8} maxLength={128} required={!optional} placeholder={ko ? "8~128자" : "8–128 characters"} />
          </label>
          {!current && <p className="break-keep text-xs leading-relaxed text-zinc-400">
            {optional && (ko ? "비워 두면 직접 수정하거나 삭제할 수 없어요. " : "Leave blank to post without editing or deletion access. ")}
            {ko ? "다른 곳에서 쓰지 않는 비밀번호를 정해 주세요. 잊어버리면 복구할 수 없어요." : "Use a unique password. Lost passwords cannot be recovered."}
          </p>}
          {error && <p role="alert" className="text-rose-300">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="rounded-lg px-4 py-3 hover:bg-zinc-800">{ko ? "취소" : "Cancel"}</button>
            <button type="submit" disabled={!deleting && !comment.trim() && !(tool && stars)}
              className={`rounded-lg px-5 py-3 font-semibold text-zinc-950 disabled:opacity-50 ${deleting ? "bg-rose-300 hover:bg-rose-200" : "bg-violet-300 hover:bg-violet-200"}`}>
              {busy ? (ko ? "처리 중…" : "Saving…") : deleting ? (ko ? "삭제하기" : "Delete") : current ? (ko ? "수정 완료" : "Save changes") : (ko ? "공개 등록" : "Post publicly")}
            </button>
          </div>
        </fieldset>
      </form>
    </dialog>
  );
}
