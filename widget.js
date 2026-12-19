/*
 * 「실손보험 환급 · 의료비 세액공제 실부담 계산기」 위젯 스크립트
 * - 외부 API·라이브러리 의존 없음. 모든 계산은 클라이언트에서 즉시 수행.
 * - 계산 핵심(calcAll)은 Node/브라우저 어디서든 쓸 수 있게 UMD로 내보냅니다.
 * - 설정은 config.js(window.MEDICAL_COST_CONFIG)에서 읽습니다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MedicalCostWidget = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* config.js를 못 읽었을 때 쓰는 안전한 기본값 (config.js와 같은 값 유지) */
  var FALLBACK_ASSUMPTIONS = {
    taxThresholdPct: 3,
    taxGeneralLimit: 7000000,
    taxCreditRatePct: 15,
    taxPrematureRatePct: 20,
    taxInfertilityRatePct: 30,
    localTaxPct: 10,

    gen1CoveredPct: 0,
    gen1NonCoveredPct: 0,
    gen1OutpatientDeduct: 5000,

    gen2CoveredPct: 10,
    gen2NonCoveredPct: 20,
    gen2OutClinic: 10000,
    gen2OutHospital: 15000,
    gen2OutGeneral: 15000,
    gen2OutTertiary: 20000,

    gen3CoveredPct: 10,
    gen3NonCoveredPct: 20,
    gen3OutClinic: 10000,
    gen3OutHospital: 15000,
    gen3OutGeneral: 15000,
    gen3OutTertiary: 20000,
    gen3RiderRatePct: 30,
    gen3RiderDeduct: 20000,

    gen4CoveredPct: 20,
    gen4NonCoveredPct: 30,
    gen4OutClinic: 10000,
    gen4OutHospital: 10000,
    gen4OutGeneral: 20000,
    gen4OutTertiary: 20000,
    gen4OutNonCoveredDeduct: 30000
  };

  var FALLBACK_DEFAULTS = {
    generation: '4',
    visit: 'outpatient',
    institution: 'clinic',
    rider3: false,
    covered: 300000,
    nonCovered: 3500000,
    salaryManwon: 3000,
    taxTarget: 'general'
  };

  var FALLBACK_LINKS = {
    enabled: false,
    eyebrow: '',
    title: '',
    items: []
  };

  var FALLBACK_POLICY = { label: '', url: '', openInNewTab: true };

  var INSTITUTIONS = ['clinic', 'hospital', 'general', 'tertiary'];
  var INST_LABEL = { clinic: '의원', hospital: '병원', general: '종합병원', tertiary: '상급종합병원' };
  var TARGETS = ['general', 'exempt', 'premature', 'infertility'];
  var TARGET_LABEL = {
    general: '일반 부양가족',
    exempt: '본인·6세 이하·65세 이상·장애인·산정특례',
    premature: '미숙아·선천성이상아',
    infertility: '난임시술비'
  };
  var GEN_DESC = {
    '1': '<b>1세대 구실손(2009년 9월 이전)</b> · 손해보험사 기준 자기부담 0%, 통원 1회 5,000원 공제·입원 100% 보장. 생명보험사 상품은 자기부담 20%인 경우가 있습니다.',
    '2': '<b>2세대 표준화실손(2009년 10월~2017년 3월)</b> · 선택형Ⅱ 기준 급여 10% / 비급여 20%. 통원은 비율 공제액과 기관별 최소 공제금액(의원 1만·병원·종합 1.5만·상급 2만원) 중 큰 금액. 표준형(20%/20%)·초기 선택형은 자기부담률이 다릅니다.',
    '3': '<b>3세대 착한실손(2017년 4월~2021년 6월)</b> · 선택형Ⅱ 기준 급여 10% / 비급여 20%. 3대 비급여(도수·비급여 주사·MRI) 특약은 30%·1회당 최소 2만원이며, 특약에 가입하지 않았다면 해당 비급여는 보상되지 않습니다.',
    '4': '<b>4세대 실손(2021년 7월~2026년 5월 5일)</b> · 급여 20% / 비급여 30%. 통원 최소 공제는 급여 1만원(병·의원)·2만원(종합·상급), 비급여 3만원입니다. 2026년 5월 6일 이후 가입한 5세대는 이 계산기 범위 밖입니다.'
  };

  /* ---------- 유틸 ---------- */

  function isNum(v) {
    return typeof v === 'number' && isFinite(v);
  }

  function has(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function clampNum(v, fallback, min, max) {
    var n = typeof v === 'string' && v.trim() === '' ? NaN : Number(v);
    if (!isFinite(n)) n = fallback;
    if (n < min) n = min;
    if (n > max) n = max;
    return n;
  }

  function mergeNumbers(base, extra) {
    var out = {}, k;
    for (k in base) if (has(base, k)) out[k] = base[k];
    if (extra && typeof extra === 'object') {
      for (k in extra) if (has(extra, k) && isNum(extra[k])) out[k] = extra[k];
    }
    return out;
  }

  function mergeDefaults(base, extra) {
    var out = {}, k;
    for (k in base) if (has(base, k)) out[k] = base[k];
    if (extra && typeof extra === 'object') {
      for (k in extra) if (has(extra, k) && extra[k] !== undefined && extra[k] !== null) out[k] = extra[k];
    }
    out.generation = (['1', '2', '3', '4'].indexOf(String(out.generation)) >= 0) ? String(out.generation) : base.generation;
    out.visit = (out.visit === 'inpatient') ? 'inpatient' : 'outpatient';
    out.institution = (INSTITUTIONS.indexOf(out.institution) >= 0) ? out.institution : base.institution;
    out.rider3 = !!out.rider3;
    out.taxTarget = (TARGETS.indexOf(out.taxTarget) >= 0) ? out.taxTarget : base.taxTarget;
    out.covered = clampNum(out.covered, base.covered, 0, 1e12);
    out.nonCovered = clampNum(out.nonCovered, base.nonCovered, 0, 1e12);
    if (out.salaryManwon === '' || out.salaryManwon === null || out.salaryManwon === undefined) {
      out.salaryManwon = '';
    } else {
      out.salaryManwon = clampNum(out.salaryManwon, base.salaryManwon, 0, 1000000);
    }
    return out;
  }

  function genFixed(A, gen, inst) {
    var name = { clinic: 'Clinic', hospital: 'Hospital', general: 'General', tertiary: 'Tertiary' }[inst] || 'Clinic';
    var key = 'gen' + gen + 'Out' + name;
    return isNum(A[key]) ? A[key] : 0;
  }

  /* ---------- 계산 핵심 ---------- */

  /**
   * @param {Object} input { generation, visit, institution, rider3, covered, nonCovered, salaryManwon, taxTarget }
   *   - generation: '1'|'2'|'3'|'4' (보험증권 최초 가입일 기준)
   *   - visit: 'outpatient'(외래·통원) | 'inpatient'(입원)
   *   - institution: clinic(의원) | hospital(병원) | general(종합병원) | tertiary(상급종합병원)
   *   - rider3: 3세대 3대 비급여 특약(30%) 여부 (generation '3'에서만 적용)
   *   - covered: 급여 본인부담금(원), nonCovered: 비급여 진료비(원)
   *   - salaryManwon: 총급여(만원) — 비우면(null/''/0) 세액공제는 계산하지 않음
   *   - taxTarget: general | exempt | premature | infertility
   * @param {Object} assumptions config.js의 assumptions
   */
  function calcAll(input, assumptions) {
    var A = mergeNumbers(FALLBACK_ASSUMPTIONS, assumptions);
    input = input || {};

    var gen = (['1', '2', '3', '4'].indexOf(String(input.generation)) >= 0) ? String(input.generation) : FALLBACK_DEFAULTS.generation;
    var visit = (input.visit === 'inpatient') ? 'inpatient' : 'outpatient';
    var inst = (INSTITUTIONS.indexOf(input.institution) >= 0) ? input.institution : 'clinic';
    var rider3 = (gen === '3') && !!input.rider3;

    var G = Math.round(clampNum(input.covered, FALLBACK_DEFAULTS.covered, 0, 1e12));
    var N = Math.round(clampNum(input.nonCovered, FALLBACK_DEFAULTS.nonCovered, 0, 1e12));
    var total = G + N;

    var rateCoveredPct = 0, rateNonCoveredPct = 0;
    var coveredClaim = null, nonCoveredClaim = null;
    var ratioCovered = null, ratioNonCovered = null, ratioDeduct = null, fixedDeduct = null;
    var mode = '';
    var claim = 0;

    if (gen === '1') {
      rateCoveredPct = A.gen1CoveredPct;
      rateNonCoveredPct = A.gen1NonCoveredPct;
      if (visit === 'outpatient') {
        mode = 'gen1_out';
        fixedDeduct = A.gen1OutpatientDeduct;
        claim = Math.max(0, Math.round(total - fixedDeduct));
      } else {
        mode = 'gen1_in';
        fixedDeduct = 0;
        claim = total;
      }
    } else if (gen === '2' || (gen === '3' && !rider3)) {
      rateCoveredPct = (gen === '2') ? A.gen2CoveredPct : A.gen3CoveredPct;
      rateNonCoveredPct = (gen === '2') ? A.gen2NonCoveredPct : A.gen3NonCoveredPct;
      ratioCovered = G * rateCoveredPct / 100;
      ratioNonCovered = N * rateNonCoveredPct / 100;
      if (visit === 'inpatient') {
        mode = 'inpatient_split';
        coveredClaim = Math.max(0, Math.round(G - ratioCovered));
        nonCoveredClaim = Math.max(0, Math.round(N - ratioNonCovered));
        claim = coveredClaim + nonCoveredClaim;
      } else {
        mode = 'outpatient_combined';
        ratioDeduct = ratioCovered + ratioNonCovered;
        fixedDeduct = genFixed(A, gen, inst);
        claim = Math.max(0, Math.round(total - Math.max(ratioDeduct, fixedDeduct)));
      }
    } else if (gen === '3' && rider3) {
      rateCoveredPct = A.gen3CoveredPct;
      rateNonCoveredPct = A.gen3RiderRatePct;
      ratioCovered = G * rateCoveredPct / 100;
      ratioNonCovered = N * rateNonCoveredPct / 100;
      if (visit === 'outpatient') {
        mode = 'gen3_rider_out';
        fixedDeduct = genFixed(A, '3', inst);
        coveredClaim = Math.max(0, Math.round(G - Math.max(ratioCovered, fixedDeduct)));
        nonCoveredClaim = Math.max(0, Math.round(N - Math.max(ratioNonCovered, A.gen3RiderDeduct)));
        claim = coveredClaim + nonCoveredClaim;
      } else {
        mode = 'gen3_rider_in';
        coveredClaim = Math.max(0, Math.round(G - ratioCovered));
        nonCoveredClaim = Math.max(0, Math.round(N - Math.max(ratioNonCovered, A.gen3RiderDeduct)));
        claim = coveredClaim + nonCoveredClaim;
      }
    } else { /* gen === '4' */
      rateCoveredPct = A.gen4CoveredPct;
      rateNonCoveredPct = A.gen4NonCoveredPct;
      ratioCovered = G * rateCoveredPct / 100;
      ratioNonCovered = N * rateNonCoveredPct / 100;
      if (visit === 'outpatient') {
        mode = 'gen4_out';
        fixedDeduct = genFixed(A, '4', inst);
        coveredClaim = Math.max(0, Math.round(G - Math.max(ratioCovered, fixedDeduct)));
        nonCoveredClaim = Math.max(0, Math.round(N - Math.max(ratioNonCovered, A.gen4OutNonCoveredDeduct)));
        claim = coveredClaim + nonCoveredClaim;
      } else {
        mode = 'gen4_in';
        coveredClaim = Math.max(0, Math.round(G - ratioCovered));
        nonCoveredClaim = Math.max(0, Math.round(N - ratioNonCovered));
        claim = coveredClaim + nonCoveredClaim;
      }
    }

    if (claim > total) claim = total;
    if (claim < 0) claim = 0;

    var afterInsurance = total - claim;
    var tax = calcTax(input, A, total, claim);
    var taxCredit = tax.applicable ? tax.credit : 0;
    var finalBurden = total - claim - taxCredit;

    return {
      generation: gen, visit: visit, institution: inst, rider3: rider3, total: total,
      input: {
        generation: gen, visit: visit, institution: inst, rider3: rider3,
        covered: G, nonCovered: N, total: total, taxTarget: tax.target
      },
      claim: {
        mode: mode,
        total: claim,
        appliedDeduct: total - claim,
        covered: coveredClaim,
        nonCovered: nonCoveredClaim,
        rateCoveredPct: rateCoveredPct,
        rateNonCoveredPct: rateNonCoveredPct,
        ratioCovered: ratioCovered,
        ratioNonCovered: ratioNonCovered,
        ratioDeduct: ratioDeduct,
        fixedDeduct: fixedDeduct
      },
      afterInsurance: afterInsurance,
      tax: tax,
      finalBurden: finalBurden,
      assumptions: A
    };
  }

  function calcTax(input, A, total, claim) {
    var raw = input.salaryManwon;
    var hasSalary = raw !== null && raw !== undefined && String(raw).trim() !== '' &&
      isFinite(Number(raw)) && Number(raw) > 0;
    var target = (TARGETS.indexOf(input.taxTarget) >= 0) ? input.taxTarget : 'general';
    var ratePct = target === 'premature' ? A.taxPrematureRatePct
      : target === 'infertility' ? A.taxInfertilityRatePct
      : A.taxCreditRatePct;
    var medical = Math.max(0, total - claim);

    var base = {
      applicable: hasSalary,
      possible: false,
      target: target,
      targetLabel: TARGET_LABEL[target],
      ratePct: ratePct,
      total: total,
      claim: claim,
      medicalExpense: medical,
      salaryManwon: null,
      salaryWon: 0,
      thresholdPct: A.taxThresholdPct,
      threshold: 0,
      overThreshold: 0,
      capAmount: (target === 'general') ? A.taxGeneralLimit : null,
      limited: false,
      taxable: 0,
      credit: 0,
      localTax: 0,
      creditWithoutSubtract: 0,
      overclaimRisk: 0
    };
    if (!hasSalary) return base;

    var salaryManwon = Math.min(Number(raw), 1000000);
    var salaryWon = Math.round(salaryManwon * 10000);
    var threshold = Math.round(salaryWon * A.taxThresholdPct / 100);
    var over = Math.max(0, medical - threshold);
    var capAmount = (target === 'general') ? A.taxGeneralLimit : null;
    var taxable = over;
    var limited = false;
    if (capAmount !== null && taxable > capAmount) {
      taxable = capAmount;
      limited = true;
    }
    var credit = Math.floor(taxable * ratePct / 100 + 1e-7);
    var localTax = Math.floor(credit * A.localTaxPct / 100 + 1e-7);

    /* 실손보험금을 빼지 않았을 때와 비교 (과다공제 위험 안내용) */
    var overNoSub = Math.max(0, total - threshold);
    var taxableNoSub = overNoSub;
    if (capAmount !== null && taxableNoSub > capAmount) taxableNoSub = capAmount;
    var creditNoSub = Math.floor(taxableNoSub * ratePct / 100 + 1e-7);

    base.possible = credit > 0;
    base.salaryManwon = salaryManwon;
    base.salaryWon = salaryWon;
    base.threshold = threshold;
    base.overThreshold = over;
    base.limited = limited;
    base.taxable = taxable;
    base.credit = credit;
    base.localTax = localTax;
    base.creditWithoutSubtract = creditNoSub;
    base.overclaimRisk = Math.max(0, creditNoSub - credit);
    return base;
  }

  /* ---------- 화면 렌더링 ---------- */

  function fmtWon(v) {
    var n = Math.round(Number(v) || 0);
    return n.toLocaleString('ko-KR') + '원';
  }

  function fmtNum(v) {
    var n = Math.round(Number(v) * 100) / 100;
    return n.toLocaleString('ko-KR', { maximumFractionDigits: 2 });
  }

  function fmtManwon(v) {
    return fmtNum(v) + '만원';
  }

  function setText(id, text) {
    var el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  function setRows(el, rows) {
    if (!el) return;
    el.innerHTML = '';
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var div = document.createElement('div');
      if (r.strong) div.className = 'is-strong';
      var dt = document.createElement('dt');
      dt.textContent = r.label;
      var dd = document.createElement('dd');
      dd.textContent = r.value;
      if (r.tag) {
        var em = document.createElement('em');
        em.textContent = r.tag;
        dd.appendChild(em);
      }
      div.appendChild(dt);
      div.appendChild(dd);
      el.appendChild(div);
    }
  }

  function getConfig() {
    var cfg = (typeof window !== 'undefined' && window.MEDICAL_COST_CONFIG) ? window.MEDICAL_COST_CONFIG : {};
    var links = FALLBACK_LINKS, k;
    var l = cfg.links;
    if (l && typeof l === 'object') {
      links = { enabled: l.enabled !== false, eyebrow: l.eyebrow || '', title: l.title || '', items: [] };
      if (Object.prototype.toString.call(l.items) === '[object Array]') {
        for (k = 0; k < l.items.length; k++) {
          var it = l.items[k];
          if (it && typeof it === 'object' && it.url) {
            links.items.push({ title: it.title || '', url: String(it.url), desc: it.desc || '' });
          }
        }
      }
    }
    var policy = FALLBACK_POLICY;
    if (cfg.policy && typeof cfg.policy === 'object' && cfg.policy.url) {
      policy = {
        label: cfg.policy.label || '운영 원칙',
        url: String(cfg.policy.url),
        openInNewTab: cfg.policy.openInNewTab !== false
      };
    }
    return {
      version: cfg.version || '2026-12-19',
      asOf: cfg.asOf || '2026년 12월 19일 기준 · 2026년 귀속 연말정산(소득세법 제59조의4·시행령 제118조의5) · 실손보험 표준약관 기준',
      defaults: mergeDefaults(FALLBACK_DEFAULTS, cfg.defaults),
      assumptions: mergeNumbers(FALLBACK_ASSUMPTIONS, cfg.assumptions),
      links: links,
      policy: policy
    };
  }

  function genShort(res) {
    if (res.generation === '1') return '1세대';
    if (res.generation === '2') return '2세대 선택형Ⅱ';
    if (res.generation === '3') return res.rider3 ? '3세대 + 3대 특약' : '3세대 선택형Ⅱ';
    return '4세대';
  }

  function claimBadge(res) {
    if (res.generation === '1') return '1세대 · 자기부담 0%';
    if (res.generation === '2') return '2세대 선택형Ⅱ · 10% / 20%';
    if (res.generation === '3') return res.rider3 ? '3세대 · 3대 비급여 특약 30%' : '3세대 선택형Ⅱ · 10% / 20%';
    return '4세대 · 급여 20% / 비급여 30%';
  }

  function renderGenDesc(gen) {
    var el = document.getElementById('mcw-gen-desc');
    if (el) el.innerHTML = GEN_DESC[gen] || GEN_DESC['4'];
  }

  function renderSummary(res) {
    var t = res.tax;
    setText('mcw-claim', fmtWon(res.claim.total));
    setText('mcw-claim-sub', res.claim.total > 0
      ? (genShort(res) + ' · 공제 ' + fmtWon(res.claim.appliedDeduct))
      : '공제금액 이하로 예상 청구액 없음');

    setText('mcw-after', fmtWon(res.afterInsurance));
    setText('mcw-after-sub', '진료비 ' + fmtWon(res.total) + ' − 실손 ' + fmtWon(res.claim.total));

    if (!t.applicable) {
      setText('mcw-tax', '총급여 입력');
      setText('mcw-tax-sub', '총급여를 입력하면 세액공제 가능 여부와 예상 절세액을 계산합니다');
    } else if (t.possible) {
      setText('mcw-tax', fmtWon(t.credit));
      setText('mcw-tax-sub', '가능 · 공제대상 ' + fmtWon(t.taxable) + ' × ' + fmtNum(t.ratePct) + '%');
    } else {
      setText('mcw-tax', fmtWon(0));
      var why = t.medicalExpense <= 0 ? '실손 차감 후 의료비 0원'
        : (t.overThreshold <= 0 ? '총급여 3% 문턱 미달' : '공제액 0원');
      setText('mcw-tax-sub', '불가 · ' + why);
    }

    var credit = t.applicable ? t.credit : 0;
    setText('mcw-final', fmtWon(res.finalBurden));
    setText('mcw-final-sub', '실부담 ' + fmtWon(res.afterInsurance) + ' − 세액공제 ' + fmtWon(credit));
  }

  function renderClaim(res) {
    var c = res.claim;
    var A = res.assumptions;
    var total = res.total, claim = c.total;
    var G = res.input.covered, N = res.input.nonCovered;
    var inst = INST_LABEL[res.institution] || '의원';
    var mode = c.mode;
    var rows = [];
    var detail = '';

    if (mode === 'gen1_out') {
      rows = [
        { label: '진료비 합계 (급여 + 비급여)', value: fmtWon(total) },
        { label: '통원 공제금액 (1회)', value: fmtWon(c.appliedDeduct) },
        { label: '예상 청구액 (공제 후 100%)', value: fmtWon(claim), strong: true }
      ];
      detail = '1세대 구실손(손해보험사 기준)은 급여·비급여 자기부담 없이 통원 1회당 ' + fmtWon(A.gen1OutpatientDeduct) +
        '만 공제합니다. 생명보험사 1세대(자기부담 20%)나 일부 상품(1만원 공제)은 다를 수 있습니다.' +
        ((claim === 0 && total > 0) ? ' 이 진료비(' + fmtWon(total) + ')가 공제금액보다 적어 예상 청구액은 0원입니다.' : '');
    } else if (mode === 'gen1_in') {
      rows = [
        { label: '진료비 합계 (급여 + 비급여)', value: fmtWon(total) },
        { label: '자기부담 (0%)', value: fmtWon(0) },
        { label: '예상 청구액 (입원 100% 보장)', value: fmtWon(claim), strong: true }
      ];
      detail = '1세대 구실손(손해보험사 기준)은 입원 시 자기부담 없이 급여·비급여를 100% 보장합니다. 생명보험사 상품은 20% 자기부담인 경우가 있습니다.';
    } else if (mode === 'inpatient_split') {
      rows = [
        { label: '진료비 합계 (급여 + 비급여)', value: fmtWon(total) },
        { label: '급여 자기부담 (' + fmtNum(c.rateCoveredPct) + '%)', value: '− ' + fmtWon(G - c.covered) },
        { label: '비급여 자기부담 (' + fmtNum(c.rateNonCoveredPct) + '%)', value: '− ' + fmtWon(N - c.nonCovered) },
        { label: '└ 급여 청구', value: fmtWon(c.covered) },
        { label: '└ 비급여 청구', value: fmtWon(c.nonCovered) },
        { label: '예상 청구액', value: fmtWon(claim), strong: true }
      ];
      detail = '입원은 통원처럼 정액 공제 없이 자기부담률만 적용합니다. 급여 본인부담금의 ' + fmtNum(c.rateCoveredPct) +
        '%, 비급여 진료비의 ' + fmtNum(c.rateNonCoveredPct) + '%를 각각 뺀 금액입니다.';
      if (res.generation === '2') detail += ' 2세대 선택형Ⅱ 기준이며 표준형(급여·비급여 20%)·초기 선택형(10%)은 다릅니다.';
      if (res.generation === '3') detail += ' 3세대 선택형Ⅱ 기준이며 표준형(급여·비급여 20%)은 다릅니다. 3대 비급여(도수·주사·MRI) 특약에 가입하지 않았다면 해당 비급여는 보상되지 않습니다.';
    } else if (mode === 'outpatient_combined') {
      rows = [
        { label: '진료비 합계 (급여 + 비급여)', value: fmtWon(total) },
        { label: '급여 공제 (' + fmtNum(c.rateCoveredPct) + '%)', value: fmtWon(c.ratioCovered) },
        { label: '비급여 공제 (' + fmtNum(c.rateNonCoveredPct) + '%)', value: fmtWon(c.ratioNonCovered) },
        { label: '비율 공제 합계', value: fmtWon(c.ratioDeduct) },
        { label: '기관별 최소 공제금액 (' + inst + ')', value: fmtWon(c.fixedDeduct) },
        { label: '적용 공제금액 (둘 중 큰 금액)', value: fmtWon(c.appliedDeduct) },
        { label: '예상 청구액', value: fmtWon(claim), strong: true }
      ];
      detail = '통원은 비율 공제액(급여 ' + fmtNum(c.rateCoveredPct) + '% + 비급여 ' + fmtNum(c.rateNonCoveredPct) +
        '%)과 기관별 최소 공제금액(' + inst + ' ' + fmtWon(c.fixedDeduct) + ') 중 큰 금액 하나만 뺍니다. ' +
        (res.generation === '2' ? '2세대 선택형Ⅱ 기준(표준형·초기 선택형은 다름)이며, ' : '3세대 선택형Ⅱ 기준(표준형은 다름)이며, ') +
        '처방조제비 별도 공제(2·3세대 8,000원)와 통원 회당·연간 한도는 반영하지 않았습니다.';
    } else if (mode === 'gen3_rider_out') {
      rows = [
        { label: '진료비 합계 (급여 + 비급여)', value: fmtWon(total) },
        { label: '급여 공제 (10% vs ' + inst + ' 최소 ' + fmtWon(c.fixedDeduct) + ')', value: fmtWon(G - c.covered) },
        { label: '비급여 공제 (특약 30% vs 1회 ' + fmtWon(A.gen3RiderDeduct) + ')', value: fmtWon(N - c.nonCovered) },
        { label: '└ 급여 청구', value: fmtWon(c.covered) },
        { label: '└ 비급여 청구', value: fmtWon(c.nonCovered) },
        { label: '예상 청구액', value: fmtWon(claim), strong: true }
      ];
      detail = '3대 비급여 특약(도수치료·체외충격파·증식치료, 비급여 주사, 비급여 MRI) 가입으로 보고 입력한 비급여 진료비 전체에 ' +
        fmtNum(c.rateNonCoveredPct) + '%와 1회당 ' + fmtWon(A.gen3RiderDeduct) + ' 중 큰 금액을 적용했습니다. 급여는 선택형Ⅱ 기준(' +
        fmtNum(c.rateCoveredPct) + '%와 ' + inst + ' 최소 ' + fmtWon(c.fixedDeduct) + ' 중 큰 금액)입니다. 항목별 연간 한도(도수 350만·주사 250만·MRI 300만원)와 처방조제 8천원 공제는 반영하지 않았습니다.';
    } else if (mode === 'gen3_rider_in') {
      rows = [
        { label: '진료비 합계 (급여 + 비급여)', value: fmtWon(total) },
        { label: '급여 자기부담 (' + fmtNum(c.rateCoveredPct) + '%)', value: '− ' + fmtWon(G - c.covered) },
        { label: '비급여 특약 자기부담 (30% vs 1회 ' + fmtWon(A.gen3RiderDeduct) + ')', value: '− ' + fmtWon(N - c.nonCovered) },
        { label: '└ 급여 청구', value: fmtWon(c.covered) },
        { label: '└ 비급여 청구', value: fmtWon(c.nonCovered) },
        { label: '예상 청구액', value: fmtWon(claim), strong: true }
      ];
      detail = '3대 비급여 특약 가입으로 보고 비급여 진료비 전체에 ' + fmtNum(c.rateNonCoveredPct) + '%와 1회당 ' + fmtWon(A.gen3RiderDeduct) +
        ' 중 큰 금액을, 급여는 선택형Ⅱ 기준 ' + fmtNum(c.rateCoveredPct) + '%를 각각 공제했습니다. 항목별 연간 한도(도수 350만·주사 250만·MRI 300만원)는 반영하지 않았습니다.';
    } else if (mode === 'gen4_out') {
      rows = [
        { label: '진료비 합계 (급여 + 비급여)', value: fmtWon(total) },
        { label: '급여 공제 (20% vs ' + inst + ' 최소 ' + fmtWon(c.fixedDeduct) + ')', value: fmtWon(G - c.covered) },
        { label: '비급여 공제 (30% vs ' + fmtWon(A.gen4OutNonCoveredDeduct) + ')', value: fmtWon(N - c.nonCovered) },
        { label: '└ 급여 청구', value: fmtWon(c.covered) },
        { label: '└ 비급여 청구', value: fmtWon(c.nonCovered) },
        { label: '예상 청구액', value: fmtWon(claim), strong: true }
      ];
      detail = '4세대는 급여(주계약)와 비급여(특약)를 따로 계산합니다. 급여는 ' + fmtNum(c.rateCoveredPct) + '%와 기관별 최소 공제(' +
        (res.institution === 'clinic' || res.institution === 'hospital' ? '병·의원 1만원' : '종합·상급 2만원') + ') 중 큰 금액, 비급여는 ' +
        fmtNum(c.rateNonCoveredPct) + '%와 ' + fmtWon(A.gen4OutNonCoveredDeduct) + ' 중 큰 금액을 각각 뺍니다. 3대 비급여도 같은 기준이며, 통원 1회당 한도(가입금액별 10~20만원)는 반영하지 않았습니다.';
    } else { /* gen4_in */
      rows = [
        { label: '진료비 합계 (급여 + 비급여)', value: fmtWon(total) },
        { label: '급여 자기부담 (' + fmtNum(c.rateCoveredPct) + '%)', value: '− ' + fmtWon(G - c.covered) },
        { label: '비급여 자기부담 (' + fmtNum(c.rateNonCoveredPct) + '%)', value: '− ' + fmtWon(N - c.nonCovered) },
        { label: '└ 급여 청구', value: fmtWon(c.covered) },
        { label: '└ 비급여 청구', value: fmtWon(c.nonCovered) },
        { label: '예상 청구액', value: fmtWon(claim), strong: true }
      ];
      detail = '4세대 입원은 급여 ' + fmtNum(c.rateCoveredPct) + '%, 비급여 ' + fmtNum(c.rateNonCoveredPct) +
        '%를 각각 뺍니다. 급여 입원 자기부담금은 연 200만원을 넘으면 초과분을 보장하지만(계약일 기준 1년), 이 계산기는 한 건 기준이라 반영하지 않았습니다. 3대 비급여 입원의 1회당 최소 공제 3만원도 별도 구분 입력이 없어 반영하지 않았습니다.';
    }

    setText('mcw-claim-badge', claimBadge(res));
    setRows(document.getElementById('mcw-claim-rows'), rows);
    setText('mcw-claim-detail', detail);
  }

  function renderTax(res) {
    var t = res.tax;
    var rows = [];
    var badge = document.getElementById('mcw-tax-badge');

    if (!t.applicable) {
      if (badge) {
        badge.className = 'mcw-badge is-gen';
        badge.textContent = '총급여 입력';
      }
      rows = [
        { label: '의료비 지출액 (급여 + 비급여)', value: fmtWon(res.total) },
        { label: '− 실손보험 예상 청구액', value: '− ' + fmtWon(res.claim.total) },
        { label: '= 실손 차감 후 의료비', value: fmtWon(t.medicalExpense) },
        { label: '예상 세액공제액', value: '총급여 입력 시 계산', strong: true }
      ];
      setRows(document.getElementById('mcw-tax-rows'), rows);
      setText('mcw-tax-detail', '총급여(비과세 제외)를 입력하면 총급여 ' + fmtNum(t.thresholdPct) +
        '% 문턱, 의료비 대상별 한도, 공제율을 적용한 예상 세액공제액을 계산합니다. 실손보험금은 공제 대상 의료비에서 먼저 뺍니다(소득세법 시행령 제118조의5).');
      return;
    }

    if (badge) {
      badge.className = 'mcw-badge ' + (t.possible ? 'is-ok' : 'is-no');
      badge.textContent = t.possible ? '공제 가능' : '공제 불가';
    }

    rows = [
      { label: '의료비 지출액 (급여 + 비급여)', value: fmtWon(res.total) },
      { label: '− 실손보험 예상 청구액', value: '− ' + fmtWon(res.claim.total) },
      { label: '= 실손 차감 후 의료비', value: fmtWon(t.medicalExpense) },
      { label: '− 총급여 ' + fmtNum(t.thresholdPct) + '% 문턱 (' + fmtManwon(t.salaryManwon) + ' × ' + fmtNum(t.thresholdPct) + '%)', value: '− ' + fmtWon(t.threshold) },
      { label: '= 문턱 초과 금액', value: fmtWon(t.overThreshold) }
    ];
    if (t.capAmount !== null) {
      rows.push({
        label: '한도 적용 (일반 부양가족 연 ' + fmtWon(t.capAmount) + ')',
        value: fmtWon(t.taxable),
        tag: t.limited ? '한도 적용' : '한도 이내'
      });
    } else {
      rows.push({ label: '공제대상 금액 (한도 없음)', value: fmtWon(t.taxable) });
    }
    rows.push({ label: '공제율', value: fmtNum(t.ratePct) + '%' });
    rows.push({ label: '예상 세액공제액', value: fmtWon(t.credit), strong: true });
    setRows(document.getElementById('mcw-tax-rows'), rows);

    var detail;
    if (t.possible) {
      detail = '실손보험금을 뺀 의료비 ' + fmtWon(t.medicalExpense) + ' 중 총급여 ' + fmtNum(t.thresholdPct) + '% 문턱(' + fmtWon(t.threshold) +
        ')을 넘는 ' + fmtWon(t.taxable) + '의 ' + fmtNum(t.ratePct) + '%인 ' + fmtWon(t.credit) +
        '만큼 소득세가 줄어듭니다(지방소득세 10% 별도 약 ' + fmtWon(t.localTax) + '). 이 진료 한 건만 지출했다고 가정한 값입니다.';
      if (t.limited) detail += ' 일반 부양가족 의료비는 문턱 초과분 기준 연 ' + fmtWon(t.capAmount) + ' 한도라 ' + fmtWon(t.capAmount) + '까지만 공제했습니다.';
      if (t.overclaimRisk > 0) detail += ' 실손보험금을 빼지 않으면 세액공제가 ' + fmtWon(t.creditWithoutSubtract) + '으로 ' + fmtWon(t.overclaimRisk) + ' 과다계상될 수 있습니다.';
      detail += ' 산출세액이 공제액보다 적으면 실제 절세액은 줄어듭니다.';
    } else if (t.medicalExpense <= 0) {
      detail = '실손보험금이 진료비를 모두 보전해 본인이 부담한 의료비가 0원이면 의료비 세액공제 대상이 아닙니다.';
    } else if (t.overThreshold <= 0) {
      detail = '실손보험금을 뺀 의료비 ' + fmtWon(t.medicalExpense) + '이 총급여 ' + fmtNum(t.thresholdPct) + '% 문턱(' + fmtWon(t.threshold) +
        ') 이하라 이 진료 건만으로는 세액공제가 없습니다. 같은 해 다른 의료비를 합산하면 달라집니다.';
      if (t.overclaimRisk > 0) detail += ' 실손보험금을 빼지 않고 ' + fmtWon(res.total) + '을 그대로 넣으면 세액공제 ' + fmtWon(t.creditWithoutSubtract) + '이 과다계상될 수 있습니다.';
    } else {
      detail = '공제대상 금액이 ' + fmtWon(t.taxable) + '원으로 작아 원 단위 절사 후 예상 세액공제액이 0원입니다.';
    }
    setText('mcw-tax-detail', detail);
  }

  function renderNotes(cfg) {
    var A = cfg.assumptions;
    var el = document.getElementById('mcw-notes');
    if (!el) return;
    el.innerHTML =
      '<p><b>세대별 기준</b> 1세대(손해보험사) 자기부담 0%·통원 ' + fmtWon(A.gen1OutpatientDeduct) +
      ' 공제 / 2세대 선택형Ⅱ 급여 ' + fmtNum(A.gen2CoveredPct) + '%·비급여 ' + fmtNum(A.gen2NonCoveredPct) +
      '% / 3세대 선택형Ⅱ 급여 ' + fmtNum(A.gen3CoveredPct) + '%·비급여 ' + fmtNum(A.gen3NonCoveredPct) +
      '%, 3대 비급여 특약 ' + fmtNum(A.gen3RiderRatePct) + '%·1회 ' + fmtWon(A.gen3RiderDeduct) +
      ' / 4세대 급여 ' + fmtNum(A.gen4CoveredPct) + '%·비급여 ' + fmtNum(A.gen4NonCoveredPct) +
      '%, 통원 최소 공제 급여 1만원(병·의원)·2만원(종합·상급), 비급여 ' + fmtWon(A.gen4OutNonCoveredDeduct) +
      '. 2026년 5월 6일 이후 가입한 5세대(중증 비급여 30%·비중증 50%)는 이 계산기 범위 밖입니다.</p>' +
      '<p><b>세액공제</b> 2026년 귀속 소득세법 제59조의4·시행령 제118조의5. 총급여 ' + fmtNum(A.taxThresholdPct) +
      '% 초과분부터 공제하며, 일반 부양가족은 문턱 초과분 기준 연 ' + fmtWon(A.taxGeneralLimit) + ' 한도·' + fmtNum(A.taxCreditRatePct) +
      '%, 본인·6세 이하·65세 이상·장애인·산정특례는 한도 없음·' + fmtNum(A.taxCreditRatePct) + '%, 미숙아·선천성이상아 ' +
      fmtNum(A.taxPrematureRatePct) + '%, 난임시술비 ' + fmtNum(A.taxInfertilityRatePct) + '%. 실손보험금·본인부담상한제 환급금은 의료비에서 빼야 합니다.</p>' +
      '<p><b>이 진료 한 건만</b> 지출했다고 가정했습니다. 같은 해 다른 의료비가 있으면 총급여 3% 문턱은 연간 합산액에서 한 번만, 700만원 한도는 일반 부양가족 합산으로 다시 계산해야 합니다. 미용·성형, 건강기능식품, 간병비, 외국 병원비는 공제 대상이 아닙니다.</p>' +
      '<p><b>반영하지 않은 것</b> 통원 회당·연간 보장한도(4세대 회당 20만원 등)와 연간 횟수, 처방조제비 별도 공제(2·3세대 8,000원), 상급병실료 차액, 4세대 급여 입원 자기부담 연 200만원 상한, 비급여 의료이용량에 따른 보험료 할인·할증, 면책·감액·중복보험 조정. ' + cfg.asOf + '.</p>' +
      '<p><b>참고</b> 실제 지급액은 가입 특약·공제금액·비급여 할증 구간에 따라 다릅니다. 이 계산기는 참고용 추정이며 보험금 지급이나 세액을 확정하지 않습니다.</p>';
  }

  function renderLinks(cfg) {
    var box = document.getElementById('mcw-links');
    if (!box) return;
    var L = cfg.links;
    var ul = document.getElementById('mcw-link-list');
    if (!L || L.enabled === false || !L.items || !L.items.length) {
      box.hidden = true;
      if (ul) ul.innerHTML = '';
    } else {
      box.hidden = false;
      setText('mcw-links-eyebrow', L.eyebrow || '');
      setText('mcw-links-title', L.title || '');
      if (ul) {
        ul.innerHTML = '';
        for (var i = 0; i < L.items.length; i++) {
          var item = L.items[i];
          var li = document.createElement('li');
          var a = document.createElement('a');
          a.href = item.url;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          var b = document.createElement('b');
          b.textContent = item.title || item.url;
          a.appendChild(b);
          if (item.desc) {
            var s = document.createElement('small');
            s.textContent = item.desc;
            a.appendChild(s);
          }
          li.appendChild(a);
          ul.appendChild(li);
        }
      }
    }

    var pw = document.getElementById('mcw-policy-wrap');
    var pl = document.getElementById('mcw-policy-link');
    if (pw && pl) {
      if (cfg.policy && cfg.policy.url) {
        pl.href = cfg.policy.url;
        pl.textContent = cfg.policy.label || '운영 원칙';
        if (cfg.policy.openInNewTab !== false) {
          pl.target = '_blank';
          pl.rel = 'noopener noreferrer';
        } else {
          pl.removeAttribute('target');
          pl.rel = 'noopener noreferrer';
        }
        pw.hidden = false;
      } else {
        pw.hidden = true;
      }
    }
  }

  /* ---------- iframe 높이 자동 조절(postMessage) ---------- */

  function postHeight() {
    if (typeof window === 'undefined' || !window.parent || window.parent === window) return;
    try {
      var h = Math.ceil(document.documentElement.scrollHeight);
      if (document.body && document.body.scrollHeight > h) h = Math.ceil(document.body.scrollHeight);
      window.parent.postMessage({ type: 'medical-cost-widget:height', height: h }, '*');
    } catch (e) { /* ignore */ }
  }

  /* ---------- DOM 초기화 ---------- */

  var state = { cfg: null, lastResult: null, bound: false };

  function readInputs() {
    var genEl = document.querySelector('input[name="mcw-generation"]:checked');
    var visitEl = document.querySelector('input[name="mcw-visit"]:checked');
    var instEl = document.querySelector('input[name="mcw-institution"]:checked');
    var riderEl = document.getElementById('mcw-rider3');
    var coveredEl = document.getElementById('mcw-covered');
    var nonCoveredEl = document.getElementById('mcw-noncovered');
    var salaryEl = document.getElementById('mcw-salary');
    var targetEl = document.getElementById('mcw-tax-target');

    return {
      generation: genEl ? genEl.value : FALLBACK_DEFAULTS.generation,
      visit: visitEl ? visitEl.value : 'outpatient',
      institution: instEl ? instEl.value : 'clinic',
      rider3: !!(riderEl && riderEl.checked),
      covered: coveredEl ? coveredEl.value : 0,
      nonCovered: nonCoveredEl ? nonCoveredEl.value : 0,
      salaryManwon: salaryEl ? salaryEl.value : '',
      taxTarget: targetEl ? targetEl.value : 'general'
    };
  }

  function updateVisibility(inp) {
    var instField = document.getElementById('mcw-inst-field');
    if (instField) instField.hidden = (inp.visit === 'inpatient');
    var riderField = document.getElementById('mcw-rider-field');
    if (riderField) riderField.hidden = (String(inp.generation) !== '3');
  }

  function render() {
    state.cfg = getConfig();
    var inp = readInputs();
    updateVisibility(inp);
    var res = calcAll(inp, state.cfg.assumptions);
    state.lastResult = res;
    renderGenDesc(res.generation);
    renderSummary(res);
    renderClaim(res);
    renderTax(res);
    renderNotes(state.cfg);
    renderLinks(state.cfg);
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(postHeight);
    else postHeight();
    return res;
  }

  function applyDefaults() {
    var d = state.cfg.defaults;
    var gens = document.querySelectorAll('input[name="mcw-generation"]');
    for (var i = 0; i < gens.length; i++) gens[i].checked = (gens[i].value === String(d.generation));
    var visits = document.querySelectorAll('input[name="mcw-visit"]');
    for (var j = 0; j < visits.length; j++) visits[j].checked = (visits[j].value === d.visit);
    var insts = document.querySelectorAll('input[name="mcw-institution"]');
    for (var k = 0; k < insts.length; k++) insts[k].checked = (insts[k].value === d.institution);
    var riderEl = document.getElementById('mcw-rider3');
    if (riderEl) riderEl.checked = !!d.rider3;
    var coveredEl = document.getElementById('mcw-covered');
    var nonCoveredEl = document.getElementById('mcw-noncovered');
    var salaryEl = document.getElementById('mcw-salary');
    if (coveredEl) coveredEl.value = d.covered;
    if (nonCoveredEl) nonCoveredEl.value = d.nonCovered;
    if (salaryEl) salaryEl.value = (d.salaryManwon === '' || d.salaryManwon === null || d.salaryManwon === undefined) ? '' : d.salaryManwon;
    var targetEl = document.getElementById('mcw-tax-target');
    if (targetEl) targetEl.value = d.taxTarget;
  }

  function bind() {
    if (state.bound) return;
    state.bound = true;

    var ids = ['mcw-covered', 'mcw-noncovered', 'mcw-salary', 'mcw-rider3', 'mcw-tax-target'];
    for (var i = 0; i < ids.length; i++) {
      var el = document.getElementById(ids[i]);
      if (el) {
        el.addEventListener('input', render);
        el.addEventListener('change', render);
      }
    }
    var names = ['mcw-generation', 'mcw-visit', 'mcw-institution'];
    for (var n = 0; n < names.length; n++) {
      var radios = document.querySelectorAll('input[name="' + names[n] + '"]');
      for (var r = 0; r < radios.length; r++) {
        radios[r].addEventListener('change', render);
        radios[r].addEventListener('input', render);
      }
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', postHeight);
      window.addEventListener('load', postHeight);
    }
    if (typeof ResizeObserver === 'function') {
      try {
        var root = document.getElementById('mcw-root') || document.body;
        var ro = new ResizeObserver(function () { postHeight(); });
        ro.observe(root);
      } catch (e) { /* ignore */ }
    }
  }

  function init() {
    if (typeof document === 'undefined') return null;
    state.cfg = getConfig();
    if (!document.getElementById('mcw-root')) return null;
    applyDefaults();
    bind();
    return render();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }

  return {
    calcAll: calcAll,
    init: init,
    render: render,
    getLastResult: function () { return state.lastResult; },
    FALLBACK_ASSUMPTIONS: FALLBACK_ASSUMPTIONS,
    FALLBACK_DEFAULTS: FALLBACK_DEFAULTS
  };
});
