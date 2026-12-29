const sections = {
  ko: [
    ["논문을 올리기 전에",
      "공개된 논문이나 외부 AI 분석이 허용된 자료만 올려 주세요. 개인정보, 미발표 결과, 연구실 기밀은 입력하지 마세요.",
      "Research Starter Kit과 Hypothesis Maker는 PDF를 서버에 임시 저장합니다. 서버가 추출한 논문 발췌문과 입력한 연구 정보는 분석 단계에 따라 선택한 AI 제공사에 전송됩니다. 전공, 연구 경험, 프로젝트, 지도교수 지시사항은 선택 입력입니다.",
      "API 키는 서버를 거쳐 선택한 제공사에 전달됩니다. 서버 작업 파일과 브라우저 복구 기록에는 키를 저장하지 않습니다. AI 제공사의 보관 및 이용 조건은 각 서비스의 정책을 따릅니다."],
    ["보관과 작업 삭제",
      "서버는 마지막 활동 후 6시간이 지난 세션과 24시간이 지난 분석 작업을 주기적으로 정리합니다. 연결된 작업이 남아 있으면 원본 PDF도 더 오래 보관될 수 있습니다. 분석 캐시와 Word 결과는 작업과 함께 정리합니다.",
      "기기 복구를 켜면 브라우저에 세션과 작업 식별자, 선택 설정 등이 남습니다. 복구 기한은 24시간이며 만료된 기록은 다음에 확인할 때 지웁니다. 일부 입력 내용은 탭을 닫을 때까지 남을 수 있습니다. 공용 PC에서는 복구 저장을 끄세요.",
      "자료를 지우려면 해당 도구의 ‘내 자료와 API 키 지우기’를 사용하세요. 실행 중인 작업은 완료 후 삭제할 수 있습니다. 기기에서만 지우면 서버의 임시 자료는 만료 시 정리됩니다. 이미 내려받은 파일, 다른 탭, 외부 AI에 전달된 자료, 후기와 방명록 글, 오류 신고에는 적용되지 않습니다."],
    ["사용 후기와 방명록",
      "홈페이지에서 누구나 API 키나 보고서 없이 후기를 쓰고 방명록에 글을 남길 수 있습니다. 두 게시판 모두 전체 공개입니다. 연락처나 비공개 연구 정보는 적지 마세요.",
      "후기에는 입력한 닉네임, 별점, 연구 분야, 학업 단계와 내용이 공개됩니다. 닉네임은 해당 도구의 배경에도 표시될 수 있습니다. 이전 후기에는 AI 제공사와 모델이 표시될 수 있습니다. 홈페이지에서 새로 쓰는 후기에는 이 정보를 자동으로 추가하지 않습니다. 방명록에는 닉네임, 내용과 작성일이 공개됩니다. 익명으로 남기려면 닉네임을 비워 두세요.",
      "글은 Google Sheets에 보관하며 자동으로 만료되지 않습니다. 수정·삭제용 비밀번호는 후기에서는 선택 사항이고 방명록에서는 필수입니다. 글마다 다른 비밀번호를 사용하세요. 비밀번호는 검증용 해시값만 보관하므로 복구할 수 없습니다. 비밀번호를 설정하지 않았거나 잊었다면 아래 이메일로 삭제를 요청할 수 있습니다."],
    ["오류 신고",
      "오류가 나면 원인 파악을 위해 발생 시각, 제공사, 모델, 논문 수, 단계와 오류 정보를 Google Sheets에 기록할 수 있습니다. 추가 설명과 연락처는 직접 신고할 때만 받습니다. 신고 내용에는 API 키, 이메일, 논문 내용 등을 적지 마세요.",
      "새 신고에 따로 남긴 회신 연락처는 30일 후 정기적으로 지웁니다. 오류 기록 본문은 자동으로 만료되지 않습니다. 신고 삭제 요청은 아래 이메일로 보내 주세요."],
    ["방문 통계와 다른 도구",
      "조회 수, 응원 수, 도구별 보고서 수를 집계합니다. 중복 조회를 줄이기 위해 탭에 방문 여부를 기록합니다. 방문 통계에는 Google Analytics가 사용될 수 있으며 쿠키와 기기 정보가 처리될 수 있습니다. 업데이트를 열면 GitHub에서 커밋 요약을 불러옵니다.",
      "Lab Simulator는 이 브라우저에 언어와 소리 설정, 진행 중인 실습, 최근 결과와 점수 이력을 저장합니다. 이 기록은 게임 서버로 전송하지 않습니다. 브라우저의 사이트 데이터를 지우면 기록도 삭제됩니다.",
      "게임 후기를 남기면 직접 입력한 닉네임, 별점, 내용과 작성일이 공개됩니다. 게임 속 이름과 점수는 후기에 자동으로 들어가지 않습니다.",
      "FigureLab에서 편집하는 데이터는 브라우저에서 처리합니다. 외부 링크로 이동하면 해당 사이트의 정책이 적용됩니다."],
  ],
  en: [
    ["Before uploading a paper",
      "Use published papers or materials you have permission to send for external AI analysis. Leave out personal data, unpublished results and confidential lab information.",
      "Research Starter Kit and Hypothesis Maker temporarily store uploaded PDFs on the server. Depending on the analysis step, the server sends excerpts and the research details you enter to your selected AI provider. Your background, experience, project and advisor’s instructions are optional.",
      "Your API key passes through the server to your provider. We exclude it from saved job files and browser recovery records. Your provider’s own terms govern how it handles and retains data."],
    ["Retention and deletion",
      "The server periodically clears sessions after six hours of inactivity and jobs after 24 hours of inactivity. A linked job can keep its original PDF longer. The analysis cache and Word report are removed with the job.",
      "With recovery enabled, your browser saves session and job identifiers and settings. Recovery expires after 24 hours. The browser clears expired records the next time it checks them. Some input can remain in the current tab until you close it. Turn recovery off on a shared computer.",
      "Use “Delete my data and clear API key” in the tool you used. Wait for a running job to finish before deleting it. If you clear only this device, temporary server files remain until expiry. This does not delete your downloads, data in other tabs, data sent to AI providers, reviews, guestbook posts or error reports."],
    ["Reviews and guestbook",
      "Anyone can write a review or sign the guestbook on the homepage without an API key or a report. All posts are public. Leave out contact details and confidential research information.",
      "Reviews show the nickname, rating, research field, academic stage and comments you enter. Your nickname may also appear in that tool’s background. Older reviews may show the AI provider and model. We don’t automatically add these details to new homepage reviews. Guestbook posts show your nickname, message and posting date. Leave the nickname blank to post anonymously.",
      "We store posts in Google Sheets. They don’t expire automatically. A password to edit or delete a post is optional for reviews and required for the guestbook. Use a different password for each post. We keep only a hash for verification, so we can’t recover your password. If you didn’t set one or forgot it, you can request removal by email below."],
    ["Error reports",
      "When a step fails, we may record the time, provider, model, paper count, stage and error information in Google Sheets to diagnose the problem. Extra comments and contact details are optional and are collected only when you submit feedback. Leave API keys, email addresses and paper contents out of the comment.",
      "For new reports, the separate reply contact is cleared during scheduled cleanup after 30 days. Error descriptions do not expire automatically. To remove a report, email us below."],
    ["Site visits and other tools",
      "We count page views, cheers and reports generated by each tool. A tab flag helps prevent duplicate views. Google Analytics may use cookies and device information for site statistics. Opening the updates section loads commit summaries from GitHub.",
      "Lab Simulator saves language and sound settings, progress, the latest session and recent scores in this browser. These records stay on your device. Clearing site data removes them.",
      "Game reviews show the nickname, rating and comments you enter, along with the posting date. Your in-game name and score are never added automatically.",
      "FigureLab processes your data in your browser. External sites apply their own policies when you follow their links."],
  ],
};

export default function Privacy({ locale }: { locale: "ko" | "en" }) {
  const ko = locale === "ko";
  return (
    <main className="mx-auto max-w-3xl px-5 py-10 leading-relaxed text-zinc-200">
      <nav className="mb-8 flex justify-between text-sm text-violet-300">
        <a className="py-2" href={ko ? "/" : "/en"}>{ko ? "← 홈으로" : "← Home"}</a>
        <a className="py-2" lang={ko ? "en" : "ko"} href={ko ? "/en/privacy" : "/privacy"}>{ko ? "English" : "한국어"}</a>
      </nav>
      <h1 className="text-3xl font-bold">{ko ? "개인정보 처리방침" : "Privacy and data use"}</h1>
      {sections[locale].map(([title, ...paragraphs]) => (
        <section key={title} className="mt-8">
          <h2 className="text-xl font-semibold text-violet-200">{title}</h2>
          {paragraphs.map(text => <p key={text} className="mt-3 break-keep text-pretty">{text}</p>)}
        </section>
      ))}
      <footer className="mt-10 border-t border-zinc-700 pt-5">
        <h2 className="font-semibold">{ko ? "문의와 삭제 요청" : "Contact and removal requests"}</h2>
        <p className="mt-2">{ko ? "도구나 게시판 이름과 작성 시점을 알려 주세요. 비밀번호, API 키, 논문은 보내지 마세요." : "Include the tool or board name and approximate date. Please omit passwords, API keys and papers."}</p>
        <a href="mailto:kby930@gmail.com" className="inline-block py-3 text-violet-300 underline">kby930@gmail.com</a>
      </footer>
    </main>
  );
}
