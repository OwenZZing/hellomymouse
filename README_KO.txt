# Research Starter Kit — 사용 설명서 (한국어)

> 신입 대학원생을 위한 연구실 입문 가이드
> Made by @hellomymouse · kby930@gmail.com

---

## 이게 뭔가요?

연구실에 처음 들어간 대학원생(또는 학부 인턴)을 위한 도구입니다.  
연구실 논문 PDF를 폴더에 넣으면, AI가 자동으로 분석하여 아래 내용이 담긴 Word 문서를 만들어줍니다:

- 연구실 프로젝트 목록 및 개요
- 연구란 무엇인가? (학부생 눈높이 입문 설명)
- 연구실 보유 기술 / 장비 목록
- 논문별 출처와 요약, PDF 원문에서 확인한 인용문과 페이지 번호
- 소프트웨어별 사용 논문 수
- 가설 후보 H1~H7 (안전한 가설 6개 + 최신 트렌드 가설 1개)
  - 각 가설의 별점 임팩트 / 예상 기간 / 평가 지표 / Baseline / Fallback Plan
- 소요 비용 추정 (KRW 기준)
- PI 확인 체크리스트
- Background Knowledge Guide (핵심 개념 / 키워드 / 추천 저널)
- 첫 3개월 Roadmap

---

## ⚠ 분석 전 반드시 선배에게 물어보세요

AI는 논문에 적힌 내용만 보고 분석합니다. **논문과 현실 사이에는 큰 간극이 있습니다.**  
가설을 실행하기 전에 반드시 선배 또는 교수님께 아래를 확인하세요:

| 확인 항목 | 이유 |
|-----------|------|
| **논문에 나온 로봇 / 장비 / 센서가 현재도 랩에 있나요?** | 시간이 지나면서 업그레이드·교체·노후화될 수 있습니다 |
| **그 장비를 내가 사용할 수 있나요?** | 다른 프로젝트에 쓰이거나 다른 로봇 제작에 부품이 이전됐을 수 있습니다 |
| **실험 환경(서버, GPU, 시뮬레이터 라이선스)은 갖춰져 있나요?** | 인프라가 바뀌었을 수 있습니다 |
| **이 가설이 현재 랩의 방향과 맞나요?** | AI가 만든 가설은 어디까지나 후보입니다 |

> 장비 사용이 어렵다면, 보고서의 **Fallback Plan** 항목에서 시뮬레이터(Isaac Gym, Gazebo, MuJoCo 등) 대체 방안을 참고하세요.

---

## API 크레딧이 없을 때 — Claude Code로 수동 생성

API 한도 초과 또는 크레딧 부족으로 프로그램을 돌릴 수 없을 때,
Claude Code에 논문 초록을 직접 붙여넣으면 동일한 포맷의 리포트를 수동으로 만들 수 있습니다.

방법:
1. 논문 초록(Abstract)들을 복사합니다
2. Claude Code에 아래처럼 요청합니다:

    배정 프로젝트: [프로젝트명]
    아래 논문 초록을 바탕으로 Research Starter Kit 리포트를 만들어줘.
    Papers 폴더: [폴더 경로]
    [초록 붙여넣기]

3. Claude가 리포트 생성용 일회용 스크립트를 작성해줍니다 (레포 루트가 아닌 별도 폴더, 예: scratch/ 에 저장)
4. 스크립트를 실행하면 .docx 파일이 자동 생성됩니다:

    python scratch/your_report_script.py

참고: 과거 루트에 있던 generate_report_*.py 는 ../legacy_archive/ 로 이동되었습니다. 현재 앱과 drift가 있어 실행하지 마세요.

비교:
  항목                    프로그램 (API)       Claude Code 수동
  논문 분석               편당 최대 24,000자  초록 위주
  속도                    3~10분 자동          Claude 응답 후 즉시
  비용                    API 사용량에 따름    Claude Code 요금제와 사용량에 따름
  출력 포맷               동일 (.docx)         동일 (.docx)

---

## 설치 방법

설치 방식과 관계없이 AI 분석에는 인터넷 연결과 API 키가 필요합니다.

### 방법 A: exe 파일 (권장, 비개발자)

`Research Starter Kit.exe` 파일을 더블클릭하면 바로 실행됩니다.
별도 설치 필요 없습니다.

### 방법 B: Python으로 직접 실행 (개발자)

Tkinter를 포함한 Python 3.11 이상이 필요합니다. Windows에서는 Python 3.14를 권장합니다. 아래 명령은 PowerShell에서 실행하세요.

```powershell
cd Hypothesis-Finder
python -m venv venv
.\venv\Scripts\python.exe -m pip install -r requirements.txt
.\venv\Scripts\python.exe main.py
```

---

## 사용 방법

### Step 1 — 논문 준비
연구실의 최근 5년 논문 PDF를 최대한 모아 하나의 폴더에 넣습니다.  
**10~20편** 정도가 적당합니다. 너무 적으면 분석 품질이 낮아집니다.

### Step 2 — API Key 입력
프로그램 상단에서 제공사를 선택하고 해당 제공사의 API 키를 입력하세요.

| 제공사 | 기본 모델 | API 키 발급 | 요금 안내 |
|---|---|---|---|
| Anthropic | Claude Sonnet 5.5 | [키 발급](https://platform.claude.com/keys/api-keys) | [요금표](https://platform.claude.com/docs/en/about-claude/pricing) |
| OpenAI | GPT-6.1 Terra | [키 발급](https://platform.openai.com/api-keys) | [요금표](https://developers.openai.com/api/docs/pricing) |
| Google | Gemini 4 Hydrogen | [키 발급](https://aistudio.google.com/apikey) | [요금표](https://aistudio.google.com/docs/pricing) |
| OpenRouter | `openrouter/free` | [키 발급](https://openrouter.ai/settings/keys) | [무료 모델 선택 방식](https://openrouter.ai/openrouter/free) |

API 비용은 모델과 입출력 토큰 수에 따라 달라집니다. Gemini의 무료 사용 가능 여부와 [요청 한도](https://aistudio.google.com/docs/rate-limits)는 모델과 프로젝트의 요금 등급에 따라 다릅니다. OpenRouter는 요청마다 사용 가능한 무료 모델을 선택하므로 응답 품질과 대기 시간이 달라질 수 있으며 [사용 한도](https://openrouter.ai/docs/api_reference/limits)가 적용됩니다.

데스크톱 앱은 `keyring`을 통해 제공사별 API 키를 운영체제의 자격 증명 저장소에 보관합니다. 설정 파일에는 키를 비워 둡니다. 저장소를 사용할 수 없으면 다음 실행 때 키를 다시 입력하세요. 공용 컴퓨터에서는 사용 후 저장소의 `HypothesisMaker` 항목을 삭제하세요.

### Step 3 — 논문 폴더 선택
"연구실 논문 폴더" 옆 **찾기** 버튼으로 폴더를 선택합니다.

### Step 4 — (선택) 추가 참조 논문
교수님 추천 논문은 별도 폴더에 넣고 "추가 참조 논문 폴더"에서 선택합니다. 추천 논문은 연구실 보유 장비와 기술을 집계할 때 제외합니다.

### Step 5 — 프로젝트 목록 파악 (Stage 0)
**"🔍 프로젝트 목록 파악"** 버튼을 클릭합니다.  
AI가 논문 제목·초록만 빠르게 읽어 프로젝트 목록을 추출합니다. (30초~1분)

### Step 6 — 배정된 프로젝트 선택
- 교수님이 특정 프로젝트를 배정하셨다면 **"목록에서 선택"**으로 선택하거나 직접 입력하세요.
- 배정이 없다면 비워두면 모든 프로젝트를 고르게 분석합니다.

### Step 7 — (선택) 교수님 지시사항 입력
교수님이 말씀하신 방향, 선호 방법론, 참고 논문 등을 자유롭게 입력합니다.

### Step 8 — 분석 모드 선택
긴 논문은 각 섹션에서 골고루 발췌해 논문당 최대 24,000자를 분석합니다. 인용문의 쪽수는 PDF 첫 페이지를 1쪽으로 셉니다.

- **일반 모드**에서는 **분석 시작**을 누르면 가설 7개를 포함한 전체 보고서를 준비합니다.
- **독립적 사고 모드**를 선택하고 **분석 시작**을 누르면 먼저 연구실 소개, 배경지식과 논문 원문 발췌를 볼 수 있습니다. 서로 다른 한계점 3개와 자신의 가설을 입력한 뒤 **내 가설에 AI 피드백 받기**를 누르세요. 피드백만 읽고 마치거나 **AI 가설 7개 공개하기**를 눌러 전체 보고서를 준비할 수 있습니다. 작성한 내용은 피드백 요청 시 선택한 AI 제공사에 전송됩니다.

### Step 9 — 저장 및 열기
분석이 완료되면 저장 위치를 선택하고 **"📄 리포트 생성"**을 클릭합니다.

---

## 가설 임팩트 별점 가이드

| 별점 | 의미 |
|-----|-----|
| ★☆☆☆☆ | 졸업 아슬아슬. 심사위원에 많이 깎임 |
| ★★☆☆☆ | 졸업 무난. 취직은 다른 스펙이 받쳐줘야 함 |
| ★★★☆☆ | 졸업 안정적. 취직 시 논문으로 설명 가능 |
| ★★★★☆ | 졸업 오래 걸릴 수 있음. 끝나면 포지션 골라감 |
| ★★★★★ | 분야를 바꾸는 논문. 5년이 넘어도 worth it |

> ※ 예상 기간은 해당 기술을 이미 숙지한 경우 기준입니다.  
> 신기술 학습 곡선을 포함하면 실제로는 **2~3배** 소요될 수 있습니다.

---

## 주의사항

- **AI 생성 초안**입니다. 분석 결과가 부정확할 수 있습니다.
- 가설 및 별점은 AI의 추정치입니다. **반드시 지도교수님과 선배의 검토**를 받으세요.
- 교수님께 공유 시 AI 생성 초안임을 명시하세요.
- API Key는 외부에 노출되지 않도록 주의하세요.

---

## exe 빌드 방법 (개발자용)

```powershell
.\venv\Scripts\python.exe -m PyInstaller build.spec
```

빌드 완료 후 `dist/Research Starter Kit.exe` 파일을 배포하면 됩니다.

---

## 문의

- Threads: **@hellomymouse**
- Email: **kby930@gmail.com**
