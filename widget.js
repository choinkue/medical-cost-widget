/*
 * 「병원비 실손보험 환급 계산기」 위젯 스크립트 — 친근·실용·재방문 UX (2026-12-22 리뉴얼)
 * - 외부 API·라이브러리 의존 없음. 모든 계산은 클라이언트에서 즉시 수행.
 * - 계산 핵심(calcAll·calcTax)은 그대로 유지하고 화면·저장·공유만 붙였습니다.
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

  var POST_MESSAGE_TYPE = 'medical-cost-widget:height';
  var STORE_KEY = 'medical-cost-widget:v2';
  var DEMOS = {
    worker40: { gen: '4', visit: 'inpatient', covered: 100, nonCovered: 500, salary: 5000,
      note: '40대 직장인이 4세대 실손으로 입원·수술해 급여 100만원, 비급여 500만원을 냈다고 가정했어요.' },
    parents60: { gen: '3', visit: 'inpatient', covered: 200, nonCovered: 300, salary: '',
      note: '60대 부모님이 3세대 실손으로 입원해 급여 200만원, 비급여 300만원을 냈다고 가정했어요.' },
    gen2: { gen: '2', visit: 'outpatient', covered: 20, nonCovered: 80, salary: 4000,
      note: '2세대 실손 가입자가 통원으로 급여 20만원, 비급여 80만원을 썼다고 가정했어요.' }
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

  /* ---------- 계산 핵심 (원래 로직 그대로) ---------- */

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
    } else {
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

  /* ---------- 표시 도구 ---------- */

  function fmtWon(v) {
    var n = Math.round(Number(v) || 0);
    return n.toLocaleString('ko-KR') + '원';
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
      defaults: mergeDefaults(FALLBACK_DEFAULTS, cfg.defaults),
      assumptions: mergeNumbers(FALLBACK_ASSUMPTIONS, cfg.assumptions),
      links: links,
      policy: policy
    };
  }

  function setText(id, text) {
    var el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  /* ---------- 화면 렌더링 ---------- */

  function pct(part, whole) {
    if (!(whole > 0)) return 0;
    return Math.max(0, Math.min(100, part / whole * 100));
  }

  function paint(res) {
    var t = res.tax;
    var taxCredit = t.applicable ? t.credit : 0;

    setText('mcw-claim', fmtWon(res.claim.total));

    var lineEl = document.getElementById('mcw-line');
    if (lineEl) {
      if (res.total <= 0) {
        lineEl.textContent = '병원비를 넣으면 돌려받을 돈을 바로 알려드려요.';
      } else if (res.claim.total <= 0) {
        lineEl.textContent = '고른 조건에서는 실손보험에서 돌려받는 돈이 없어요.';
      } else {
        lineEl.textContent = '병원비 ' + fmtWon(res.total) + ' 중 ' + fmtWon(res.claim.total) +
          '을 돌려받고, 실제로는 ' + fmtWon(res.finalBurden) + '만 내요.';
      }
    }

    setText('mcw-burden', fmtWon(res.finalBurden));
    setText('mcw-burden-sub', '병원비 ' + fmtWon(res.total) + ' 중');

    if (!t.applicable) {
      setText('mcw-tax', '-');
      setText('mcw-tax-sub', '연봉을 넣으면 계산해요');
    } else if (t.credit > 0) {
      setText('mcw-tax', fmtWon(t.credit));
      setText('mcw-tax-sub', '연봉의 3% 넘는 병원비의 ' + t.ratePct + '%');
    } else {
      setText('mcw-tax', '0원');
      setText('mcw-tax-sub', '연봉의 3%(' + fmtWon(t.threshold) + ') 안이라 없어요');
    }

    setText('mcw-r-total', fmtWon(res.total));
    setText('mcw-r-claim', '-' + fmtWon(res.claim.total));
    setText('mcw-r-after', fmtWon(res.afterInsurance));
    setText('mcw-r-tax', '-' + fmtWon(taxCredit));

    /* 시각 비교 막대: 실손 환급 · 세금 환급 · 실제 내는 돈 */
    var pClaim = pct(res.claim.total, res.total);
    var pTax = pct(taxCredit, res.total);
    var pMine = pct(Math.max(0, res.finalBurden), res.total);
    var segClaim = document.getElementById('mcw-seg-claim');
    var segTax = document.getElementById('mcw-seg-tax');
    var segMine = document.getElementById('mcw-seg-mine');
    if (segClaim) segClaim.style.width = pClaim.toFixed(2) + '%';
    if (segTax) segTax.style.width = pTax.toFixed(2) + '%';
    if (segMine) segMine.style.width = pMine.toFixed(2) + '%';
    setText('mcw-lg-claim', fmtWon(res.claim.total));
    setText('mcw-lg-tax', t.applicable ? fmtWon(taxCredit) : '-' );
    setText('mcw-lg-mine', fmtWon(res.finalBurden));

    /* 그래서 지금 뭐 하면 되나요? */
    var msgEl = document.getElementById('mcw-msg');
    var nowEl = document.getElementById('mcw-now');
    if (msgEl) {
      var cls = 'tip';
      var txt;
      if (res.total <= 0) {
        txt = '먼저 병원비를 넣어 주세요. 급여·비급여 금액만 알면 바로 계산해 드려요.';
      } else if (res.claim.total > 0) {
        cls = 'ok';
        txt = '진료비 영수증과 세부내역서를 챙겨 보험사 앱에서 실손보험을 청구하세요.';
        if (t.applicable && t.credit > 0) txt += ' 연말정산 때 홈택스 의료비 간소화 자료도 확인하세요.';
      } else {
        txt = '이 조건에서는 실손보험 환급이 없어요. 내 보험 약관의 자기부담금(최소 공제금액)을 확인해 보세요.';
      }
      msgEl.className = 'w-msg ' + cls;
      msgEl.textContent = txt;
      if (nowEl) nowEl.className = 'w-now ' + cls;
    }
  }

  /* ---------- 가족 공유용 3줄 요약 ---------- */

  function summaryText(res) {
    if (!res) return '';
    var t = res.tax;
    var line3 = (t.applicable)
      ? '연말정산 의료비 세금 환급 ' + fmtWon(t.credit) + ' · 연봉 ' + Number(t.salaryManwon).toLocaleString('ko-KR') + '만원 기준'
      : '연봉을 넣으면 연말정산 세금 환급도 계산돼요';
    return [
      '병원비 실손·세금 환급 간이 계산 결과',
      '병원비 ' + fmtWon(res.total) + ' → 실손 환급 ' + fmtWon(res.claim.total) + ' · 실제 부담 ' + fmtWon(res.finalBurden),
      line3
    ].join('\n');
  }

  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '0';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }

  var copyTimer = null;
  function copySummary() {
    var text = summaryText(state.lastResult);
    if (!text) return;
    var fb = document.getElementById('mcw-copy-feedback');
    if (!fb) return;
    var done = function (ok) {
      fb.textContent = ok
        ? '복사됐어요! 카카오톡·문자에 붙여넣어 가족에게 보내세요.'
        : '복사가 안 됐어요. 결과를 길게 눌러 직접 복사해 주세요.';
      if (copyTimer) clearTimeout(copyTimer);
      copyTimer = setTimeout(function () { fb.textContent = ''; }, 3500);
    };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () { done(true); }).catch(function () { done(fallbackCopy(text)); });
    } else {
      done(fallbackCopy(text));
    }
  }

  function renderLinks(cfg) {
    var box = document.getElementById('mcw-cta');
    var list = document.getElementById('mcw-links');
    var titleEl = document.getElementById('mcw-links-title');
    if (!box || !list) return;

    var items = (cfg.links.enabled === false) ? [] : (cfg.links.items || []);
    var extra = [];
    if (cfg.policy && cfg.policy.url) {
      extra.push({ title: cfg.policy.label || '운영 원칙', url: cfg.policy.url });
    }

    if (items.length === 0) {
      box.hidden = true;
    } else {
      box.hidden = false;
      box.href = items[0].url;
      box.target = '_blank';
      box.rel = 'noopener noreferrer';
      setText('mcw-cta-title', items[0].title || '글 보기');
    }

    list.innerHTML = '';
    var rest = items.slice(1).concat(extra);
    for (var i = 0; i < rest.length; i++) {
      var li = document.createElement('li');
      var a = document.createElement('a');
      a.href = rest[i].url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = rest[i].title;
      li.appendChild(a);
      list.appendChild(li);
    }
    var visible = list.children.length > 0;
    list.hidden = !visible;
    if (titleEl) titleEl.hidden = !visible;
  }

  /* ---------- iframe 높이 자동 조절(postMessage) ---------- */

  function contentHeight() {
    var root = document.getElementById('mcw-root');
    if (root && typeof root.getBoundingClientRect === 'function') {
      return Math.max(1, Math.ceil(root.getBoundingClientRect().bottom + (window.scrollY || 0) + 2));
    }
    var h = Math.ceil(document.documentElement.scrollHeight);
    if (document.body && document.body.scrollHeight > h) h = Math.ceil(document.body.scrollHeight);
    return h;
  }

  function postHeight() {
    if (typeof window === 'undefined' || !window.parent || window.parent === window) return;
    try {
      window.parent.postMessage({ type: POST_MESSAGE_TYPE, height: contentHeight() }, '*');
    } catch (e) { /* ignore */ }
  }

  /* ---------- DOM 초기화 ---------- */

  var state = { cfg: null, lastResult: null, bound: false, gen: '4', visit: 'outpatient', demo: null, hydrated: false };

  /* ---------- 저장/복원 (이 기기 브라우저에만) ---------- */
  function persist() {
    if (!state.hydrated) return;
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        gen: state.gen,
        visit: state.visit,
        covered: inputValRaw('mcw-covered'),
        nonCovered: inputValRaw('mcw-noncovered'),
        salary: inputValRaw('mcw-salary'),
        demo: state.demo
      }));
    } catch (e) { /* ignore */ }
  }

  function inputValRaw(id) {
    var el = document.getElementById(id);
    return el ? el.value : '';
  }

  function pushDemoButtons() {
    var btns = document.querySelectorAll('[data-demo]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('is-on', btns[i].getAttribute('data-demo') === state.demo);
      btns[i].setAttribute('aria-pressed', String(btns[i].getAttribute('data-demo') === state.demo));
    }
    var note = document.getElementById('mcw-demo-note');
    if (note) {
      if (state.demo && DEMOS[state.demo]) {
        note.hidden = false;
        note.textContent = DEMOS[state.demo].note;
      } else {
        note.hidden = true;
        note.textContent = '';
      }
    }
  }

  function clearDemo() {
    if (state.demo === null) return;
    state.demo = null;
    pushDemoButtons();
  }

  function restore() {
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch (e) { saved = null; }
    if (!saved || typeof saved !== 'object') return;
    state.gen = (['1', '2', '3', '4'].indexOf(String(saved.gen)) >= 0) ? String(saved.gen) : state.gen;
    state.visit = saved.visit === 'inpatient' ? 'inpatient' : 'outpatient';
    var vals = { 'mcw-covered': saved.covered, 'mcw-noncovered': saved.nonCovered, 'mcw-salary': saved.salary };
    for (var id in vals) {
      if (!Object.prototype.hasOwnProperty.call(vals, id)) continue;
      var el = document.getElementById(id);
      if (!el) continue;
      if (vals[id] === undefined || vals[id] === null) continue;
      var n = Number(vals[id]);
      el.value = (vals[id] === '' || !isFinite(n)) ? '' : String(n);
    }
    state.demo = (saved.demo && DEMOS[saved.demo]) ? saved.demo : null;
    pushDemoButtons();
  }

  function numVal(id) {
    var el = document.getElementById(id);
    if (!el) return 0;
    var n = Number(el.value);
    if (!isFinite(n) || n < 0) return 0;
    return n;
  }

  function readInputs() {
    return {
      generation: state.gen,
      visit: state.visit,
      institution: 'clinic',
      rider3: false,
      covered: Math.round(numVal('mcw-covered') * 10000),
      nonCovered: Math.round(numVal('mcw-noncovered') * 10000),
      salaryManwon: numVal('mcw-salary'),
      taxTarget: 'general'
    };
  }

  function syncChips() {
    var gchips = document.querySelectorAll('[data-gen]');
    for (var i = 0; i < gchips.length; i++) gchips[i].classList.toggle('is-on', gchips[i].getAttribute('data-gen') === state.gen);
    var vchips = document.querySelectorAll('[data-visit]');
    for (var j = 0; j < vchips.length; j++) vchips[j].classList.toggle('is-on', vchips[j].getAttribute('data-visit') === state.visit);
    var chips = document.querySelectorAll('[data-target]');
    for (var k = 0; k < chips.length; k++) {
      var el = document.getElementById(chips[k].getAttribute('data-target'));
      var raw = el ? (el.value === '' ? '' : String(Number(el.value))) : null;
      var on = el && raw === chips[k].getAttribute('data-val');
      chips[k].classList.toggle('is-on', !!on);
    }
  }

  function renderDom() {
    state.cfg = getConfig();
    var res = calcAll(readInputs(), state.cfg.assumptions);
    state.lastResult = res;
    syncChips();
    pushDemoButtons();
    paint(res);
    renderLinks(state.cfg);
    persist();
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(postHeight);
    else postHeight();
    return res;
  }

  function applyDefaults() {
    var d = state.cfg.defaults;
    state.gen = d.generation;
    state.visit = d.visit;
    var map = {
      'mcw-covered': Math.round(d.covered / 10000),
      'mcw-noncovered': Math.round(d.nonCovered / 10000),
      'mcw-salary': d.salaryManwon
    };
    for (var id in map) {
      if (Object.prototype.hasOwnProperty.call(map, id)) {
        var el = document.getElementById(id);
        if (el) el.value = (map[id] === '' || map[id] === null) ? '' : map[id];
      }
    }
  }

  function bind() {
    if (state.bound) return;
    state.bound = true;

    var ids = ['mcw-covered', 'mcw-noncovered', 'mcw-salary'];
    for (var i = 0; i < ids.length; i++) {
      var el = document.getElementById(ids[i]);
      if (el) {
        el.addEventListener('input', function () { clearDemo(); renderDom(); });
        el.addEventListener('change', function () { clearDemo(); renderDom(); });
      }
    }

    var gchips = document.querySelectorAll('[data-gen]');
    for (var g = 0; g < gchips.length; g++) {
      gchips[g].addEventListener('click', function () {
        state.gen = this.getAttribute('data-gen');
        clearDemo();
        renderDom();
      });
    }
    var vchips = document.querySelectorAll('[data-visit]');
    for (var v = 0; v < vchips.length; v++) {
      vchips[v].addEventListener('click', function () {
        state.visit = this.getAttribute('data-visit') === 'inpatient' ? 'inpatient' : 'outpatient';
        clearDemo();
        renderDom();
      });
    }
    var chips = document.querySelectorAll('[data-target]');
    for (var c = 0; c < chips.length; c++) {
      chips[c].addEventListener('click', function () {
        var el = document.getElementById(this.getAttribute('data-target'));
        if (el) el.value = this.getAttribute('data-val');
        clearDemo();
        renderDom();
      });
    }

    /* 금액 더하기 칩: +10만 / +50만 / +100만 / 초기화 */
    var adders = document.querySelectorAll('[data-add]');
    for (var a = 0; a < adders.length; a++) {
      adders[a].addEventListener('click', function () {
        var el = document.getElementById(this.getAttribute('data-add'));
        var add = Number(this.getAttribute('data-val')) || 0;
        if (el) {
          if (add === 0) {
            el.value = '';
          } else {
            var cur = Number(el.value);
            if (!isFinite(cur) || cur < 0) cur = 0;
            el.value = String(cur + add);
          }
        }
        clearDemo();
        renderDom();
      });
    }

    /* 생활 예시 칩 */
    var demos = document.querySelectorAll('[data-demo]');
    for (var d = 0; d < demos.length; d++) {
      demos[d].addEventListener('click', function () {
        var key = this.getAttribute('data-demo');
        var dd = DEMOS[key];
        if (!dd) return;
        state.gen = dd.gen;
        state.visit = dd.visit;
        var map = { 'mcw-covered': dd.covered, 'mcw-noncovered': dd.nonCovered, 'mcw-salary': dd.salary };
        for (var id in map) {
          if (!Object.prototype.hasOwnProperty.call(map, id)) continue;
          var el = document.getElementById(id);
          if (el) el.value = (map[id] === '' || map[id] === null) ? '' : String(map[id]);
        }
        state.demo = key;
        renderDom();
      });
    }

    /* 새로 입력: 입력값을 비우고 저장된 값도 지움 */
    var resetBtn = document.getElementById('mcw-reset');
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        state.gen = '4';
        state.visit = 'outpatient';
        var emptyIds = ['mcw-covered', 'mcw-noncovered', 'mcw-salary'];
        for (var e = 0; e < emptyIds.length; e++) {
          var el = document.getElementById(emptyIds[e]);
          if (el) el.value = '';
        }
        state.demo = null;
        try { localStorage.removeItem(STORE_KEY); } catch (err) { /* ignore */ }
        var fb = document.getElementById('mcw-copy-feedback');
        if (fb) fb.textContent = '';
        renderDom();
      });
    }

    var copyBtn = document.getElementById('mcw-copy');
    if (copyBtn) copyBtn.addEventListener('click', copySummary);

    if (typeof window !== 'undefined') {
      window.addEventListener('resize', postHeight);
      window.addEventListener('load', postHeight);
    }
    if (typeof ResizeObserver === 'function') {
      try {
        var root = document.getElementById('mcw-root') || document.body;
        new ResizeObserver(function () { postHeight(); }).observe(root);
      } catch (e) { /* ignore */ }
    }
  }

  function init() {
    if (typeof document === 'undefined') return null;
    state.cfg = getConfig();
    if (!document.getElementById('mcw-root')) return null;
    applyDefaults();
    restore();
    bind();
    var res = renderDom();
    state.hydrated = true;
    return res;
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
    render: renderDom,
    getLastResult: function () { return state.lastResult; },
    POST_MESSAGE_TYPE: POST_MESSAGE_TYPE,
    FALLBACK_ASSUMPTIONS: FALLBACK_ASSUMPTIONS,
    FALLBACK_DEFAULTS: FALLBACK_DEFAULTS
  };
});
