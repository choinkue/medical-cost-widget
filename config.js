/*
 * 「실손보험 환급 · 의료비 세액공제 실부담 계산기」 설정 파일
 * -----------------------------------------------------------
 * 계산 가정(세대별 자기부담률·통원 최소 공제금액·세액공제 기준)과
 * 결과 하단 '함께 보면 좋은 내과 글' 링크를 이 파일 하나에서 바꿉니다.
 *
 * 기준: 2026-12-19
 *  - 실손보험: 보험업감독업무시행세칙 [별표 15] 실손의료보험 표준약관(세대별 자기부담률·통원 공제금액)
 *  - 연말정산: 2026년 귀속 소득세법 제59조의4 · 소득세법 시행령 제118조의5
 */
window.MEDICAL_COST_CONFIG = {
  version: "2026-12-19",
  asOf: "2026년 12월 19일 기준 · 2026년 귀속 연말정산(소득세법 제59조의4·시행령 제118조의5) · 실손보험 표준약관 기준",

  /* 초기 입력값 (예시: 4세대 · 의원 외래 · 급여 30만원 + 비급여 350만원 · 총급여 3,000만원) */
  defaults: {
    generation: "4",        // "1" | "2" | "3" | "4"
    visit: "outpatient",    // outpatient(외래·통원) | inpatient(입원)
    institution: "clinic",  // clinic(의원) | hospital(병원) | general(종합병원) | tertiary(상급종합병원)
    rider3: false,          // 3세대 3대 비급여 특약(30%) — generation "3"에서만 적용
    covered: 300000,        // 급여 본인부담금(원)
    nonCovered: 3500000,    // 비급여 진료비(원)
    salaryManwon: 3000,     // 총급여(만원) — 비우면 세액공제 계산 안 함
    taxTarget: "general"    // general | exempt | premature | infertility
  },

  /* 계산 가정 — 수치를 바꾸면 계산기 전체에 즉시 반영됩니다 */
  assumptions: {
    /* 연말정산 의료비 세액공제 (2026년 귀속) */
    taxThresholdPct: 3,          // 총급여 3% 초과분부터 공제
    taxGeneralLimit: 7000000,    // 일반 부양가족 공제대상 금액 연 700만원 한도
    taxCreditRatePct: 15,        // 기본 공제율 15%
    taxPrematureRatePct: 20,     // 미숙아·선천성이상아 20%
    taxInfertilityRatePct: 30,   // 난임시술비 30%
    localTaxPct: 10,             // 지방소득세(소득세의 10%, 참고 표시)

    /* 1세대 구실손 (~2009.9, 손해보험사 기준) */
    gen1CoveredPct: 0,
    gen1NonCoveredPct: 0,
    gen1OutpatientDeduct: 5000,  // 통원 1회당 공제 5,000원

    /* 2세대 표준화실손 (2009.10~2017.3, 선택형Ⅱ 기준) */
    gen2CoveredPct: 10,
    gen2NonCoveredPct: 20,
    gen2OutClinic: 10000, gen2OutHospital: 15000, gen2OutGeneral: 15000, gen2OutTertiary: 20000,

    /* 3세대 착한실손 (2017.4~2021.6, 선택형Ⅱ 기준) */
    gen3CoveredPct: 10,
    gen3NonCoveredPct: 20,
    gen3OutClinic: 10000, gen3OutHospital: 15000, gen3OutGeneral: 15000, gen3OutTertiary: 20000,
    gen3RiderRatePct: 30,        // 3대 비급여 특약 자기부담률 30%
    gen3RiderDeduct: 20000,      // 3대 비급여 특약 1회당 최소 공제 2만원

    /* 4세대 실손 (2021.7~2026.5.5) */
    gen4CoveredPct: 20,
    gen4NonCoveredPct: 30,
    gen4OutClinic: 10000, gen4OutHospital: 10000, gen4OutGeneral: 20000, gen4OutTertiary: 20000,
    gen4OutNonCoveredDeduct: 30000  // 비급여 통원 최소 공제 3만원
  },

  /* 결과 하단 — 내과 건강노트 라이브 링크
   * https://health-liver.tistory.com/sitemap.xml 에서 실제 확인한 URL만 사용합니다(2026-12-19 확인, HTTP 200). */
  links: {
    enabled: true,
    eyebrow: "내과 건강노트",
    title: "함께 보면 좋은 내과 글",
    items: [
      {
        title: "국가건강검진 12월 31일 마감, 미루면 생기는 불이익과 예약 팁",
        url: "https://health-liver.tistory.com/entry/national-checkup-deadline-dec31-2026",
        desc: "2026년 국가건강검진은 12월 31일까지 검사를 마쳐야 합니다. 일정과 예약 팁을 정리했습니다."
      },
      {
        title: "LDL 콜레스테롤 130, 약은 아직입니다 — 160과 기준이 갈리는 이유",
        url: "https://health-liver.tistory.com/entry/ldl-130-statin-risk-group-2026",
        desc: "검진표 LDL 130은 '정상B(경계)'입니다. 약 시작 기준이 위험군에 따라 어떻게 갈리는지 설명합니다."
      },
      {
        title: "타미플루 48시간, 유행주의보엔 검사 없이 급여",
        url: "https://health-liver.tistory.com/entry/tamiflu-48h-flu-advisory-coverage-2026",
        desc: "유행주의보 기간에는 고위험군이면 검사 없이도 타미플루 급여가 됩니다. 급여와 비급여가 갈리는 조건입니다."
      },
      {
        title: "검진표 공복혈당 110 나왔을 때 5년 뒤 벌어지는 일",
        url: "https://health-liver.tistory.com/entry/fasting-blood-sugar-110-prediabetes-5-years",
        desc: "공복혈당 110은 정상도 당뇨도 아닌 '당뇨병 전단계'입니다. 5년 뒤 방향을 가르는 숫자를 풀었습니다."
      }
    ]
  },

  /* 하단 참고 문단에 붙는 운영 원칙 링크
   * 2026-12-26: 구 entry 글(운영 원칙, 내과 비공개 전환 예정) → /pages/editorial 로 교체(HTTP 200 확인). */
  policy: {
    label: "내과 건강노트 운영 원칙 — 의료 정보 출처와 검수 기준",
    url: "https://health-liver.tistory.com/pages/editorial",
    openInNewTab: true
  }
};
