(function () {
  'use strict';

  var STORAGE_DRAFT_KEY = 'lj_ayur_draft_v1';
  var STORAGE_RESULT_KEY = 'lj_ayur_result_v1';

  var state = {
    step: 0, // 0: 出生情報, 1..6: ブロック1..6, 7: ブロック7＋確認
    questions: null,
    birth: { dob: '', tob: '', tob_unknown: false, city: '', email: '' },
    selected: new Set(),
    recent_spikes: new Set(),
    time_axis: 'T1',
    meta_check: '',
    external_factors: new Set()
  };

  function restoreDraft() {
    try {
      var raw = sessionStorage.getItem(STORAGE_DRAFT_KEY);
      if (!raw) return;
      var saved = JSON.parse(raw);
      if (saved.birth) state.birth = Object.assign(state.birth, saved.birth);
      if (Array.isArray(saved.selected_chips)) state.selected = new Set(saved.selected_chips);
      if (Array.isArray(saved.recent_spikes)) state.recent_spikes = new Set(saved.recent_spikes);
      if (saved.time_axis) state.time_axis = saved.time_axis;
      if (saved.meta_check) state.meta_check = saved.meta_check;
      if (Array.isArray(saved.external_factors)) state.external_factors = new Set(saved.external_factors);
    } catch (e) { /* ignore */ }
  }

  function saveDraft() {
    try {
      sessionStorage.setItem(STORAGE_DRAFT_KEY, JSON.stringify({
        birth: state.birth,
        selected_chips: Array.from(state.selected),
        recent_spikes: Array.from(state.recent_spikes),
        time_axis: state.time_axis,
        meta_check: state.meta_check,
        external_factors: Array.from(state.external_factors)
      }));
    } catch (e) { /* ignore */ }
  }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.indexOf('on') === 0) node.addEventListener(k.slice(2), attrs[k]);
        else node.setAttribute(k, attrs[k]);
      });
    }
    (children || []).forEach(function (c) {
      if (typeof c === 'string') node.appendChild(document.createTextNode(c));
      else if (c) node.appendChild(c);
    });
    return node;
  }

  function render(opts) {
    var root = document.getElementById('ayur-step-root');
    var stepLabel = document.getElementById('ayur-step-label');
    var stepPct = document.getElementById('ayur-step-pct');
    var bar = document.getElementById('ayur-progress-bar');
    var prevBtn = document.getElementById('ayur-prev-btn');
    var nextBtn = document.getElementById('ayur-next-btn');
    var errBox = document.getElementById('ayur-error');
    if (!root || !state.questions) return;

    errBox.textContent = '';
    root.innerHTML = '';

    var totalSteps = 8; // 0..7
    var pct = Math.round(((state.step + 1) / totalSteps) * 100);
    bar.style.width = pct + '%';
    stepPct.textContent = (state.step + 1) + ' / ' + totalSteps;
    prevBtn.style.visibility = state.step === 0 ? 'hidden' : 'visible';

    if (state.step === 0) {
      stepLabel.textContent = 'Step 1｜出生情報';
      nextBtn.textContent = '次へ（ブロック①へ）';
      renderBirthStep(root);
    } else if (state.step >= 1 && state.step <= 6) {
      var blk = state.questions.blocks[state.step - 1];
      stepLabel.textContent = 'Step 2｜' + blk.title;
      var blockSelectedCount = blk.chips.filter(function (c) { return state.selected.has(c.id); }).length;
      nextBtn.textContent = blockSelectedCount === 0
        ? 'あてはまるものなし（次へ）'
        : blockSelectedCount + '件選択して次へ';
      renderBlockStep(root, blk);
    } else {
      stepLabel.textContent = 'Step 3｜時期の感覚・確認';
      nextBtn.textContent = '鑑定書を生成する（全5章）';
      renderBlock7Step(root);
    }
    if (opts && opts.scrollTop) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function renderBirthStep(root) {
    root.appendChild(el('p', { class: 'ayur-lead-note' }, [
      '生まれ持った器（出生図）と今の反応のギャップを見るため、出生データを入力してください。',
      '出生時刻が分からない場合もチェックを入れればそのまま作成できます。'
    ]));

    var dobInput = el('input', { type: 'date', id: 'ayur-dob', value: state.birth.dob || '' });
    dobInput.addEventListener('input', function () { state.birth.dob = dobInput.value; saveDraft(); });
    root.appendChild(el('div', { class: 'ayur-field' }, [
      el('label', { for: 'ayur-dob', text: '生年月日（必須）' }),
      dobInput
    ]));

    var tobInput = el('input', { type: 'time', id: 'ayur-tob', value: state.birth.tob || '' });
    tobInput.disabled = Boolean(state.birth.tob_unknown);
    tobInput.addEventListener('input', function () { state.birth.tob = tobInput.value; saveDraft(); });

    var unkInput = el('input', { type: 'checkbox', id: 'ayur-tob-unk' });
    unkInput.checked = Boolean(state.birth.tob_unknown);
    unkInput.addEventListener('change', function () {
      state.birth.tob_unknown = unkInput.checked;
      tobInput.disabled = unkInput.checked;
      if (unkInput.checked) { state.birth.tob = ''; tobInput.value = ''; }
      saveDraft();
    });

    root.appendChild(el('div', { class: 'ayur-field' }, [
      el('label', { for: 'ayur-tob', text: '出生時刻' }),
      tobInput,
      el('label', { class: 'ayur-check-inline' }, [
        unkInput,
        '出生時刻が分からない（月・月宿・惑星・ダシャー中心で算出します）'
      ])
    ]));

    var cityInput = el('input', {
      type: 'text',
      id: 'ayur-city',
      placeholder: '例: 東京都千代田区',
      value: state.birth.city || ''
    });
    cityInput.addEventListener('input', function () { state.birth.city = cityInput.value; saveDraft(); });
    root.appendChild(el('div', { class: 'ayur-field' }, [
      el('label', { for: 'ayur-city', text: '出生地（必須）' }),
      cityInput
    ]));

    var sampleBtn = el('button', {
      type: 'button',
      class: 'ayur-btn-secondary',
      text: 'テスト用サンプル出生データを入れる（1970-01-09 13:31 東京都千代田区）',
      onclick: function () {
        state.birth = { dob: '1970-01-09', tob: '13:31', tob_unknown: false, city: '東京都千代田区', email: '' };
        saveDraft();
        render();
      }
    });
    root.appendChild(el('div', { class: 'ayur-field' }, [sampleBtn]));
  }

  function renderBlockStep(root, blk) {
    root.appendChild(el('p', { class: 'ayur-lead-note' }, [
      '「自分はそういう体質か？」とは考えず、',
      el('strong', { text: '「実際にそういう場面があるか」' }),
      'だけで選んでください（複数選択OK・0個スキップOK）。'
    ]));

    var list = el('div', { class: 'ayur-chip-list' });
    blk.chips.forEach(function (chip) {
      var active = state.selected.has(chip.id);
      var mark = el('span', { class: 'ayur-chip-mark', text: active ? '✓' : '' });
      var btn = el('button', {
        type: 'button',
        class: 'ayur-chip-btn',
        'aria-pressed': active ? 'true' : 'false',
        onclick: function () {
          if (state.selected.has(chip.id)) {
            state.selected.delete(chip.id);
            state.recent_spikes.delete(chip.id);
          } else {
            state.selected.add(chip.id);
          }
          saveDraft();
          var nowActive = state.selected.has(chip.id);
          btn.setAttribute('aria-pressed', nowActive ? 'true' : 'false');
          mark.textContent = nowActive ? '✓' : '';
          var count = blk.chips.filter(function (c) { return state.selected.has(c.id); }).length;
          var nextBtn = document.getElementById('ayur-next-btn');
          if (nextBtn) nextBtn.textContent = count === 0 ? 'あてはまるものなし（次へ）' : count + '件選択して次へ';
        }
      }, [mark, el('span', { text: chip.text })]);
      list.appendChild(btn);
    });
    root.appendChild(list);
  }

  function renderBlock7Step(root) {
    var b7 = state.questions.block7;
    root.appendChild(el('p', { class: 'ayur-lead-note', text: '最後に、選んだ反応が「いつ頃からあるか」と、これまでの診断で感じた違和感があれば教えてください。' }));

    root.appendChild(el('p', { class: 'ayur-section-sub', text: '1. 選んだ反応はいつ頃から？（1つ選択）' }));
    var tGroup = el('div', { class: 'ayur-radio-group' });
    var tButtons = [];
    b7.time_axis.forEach(function (item) {
      var active = state.time_axis === item.id;
      var mark = el('span', { class: 'ayur-chip-mark', text: active ? '●' : '' });
      var btn = el('button', {
        type: 'button',
        class: 'ayur-chip-btn',
        'aria-pressed': active ? 'true' : 'false',
        onclick: function () {
          state.time_axis = item.id;
          saveDraft();
          tButtons.forEach(function (entry) {
            var on = entry.id === state.time_axis;
            entry.btn.setAttribute('aria-pressed', on ? 'true' : 'false');
            entry.mark.textContent = on ? '●' : '';
          });
        }
      }, [mark, el('span', { text: item.text })]);
      tButtons.push({ id: item.id, btn: btn, mark: mark });
      tGroup.appendChild(btn);
    });
    root.appendChild(tGroup);

    // 再表示タップ（任意・最大3つ）：選択済みチップから「とくに最近だけ・嫌な時期だけ強まる」ものをタップ
    state.recent_spikes.forEach(function (id) {
      if (!state.selected.has(id)) state.recent_spikes.delete(id);
    });
    var pickedChips = [];
    state.questions.blocks.forEach(function (b) {
      b.chips.forEach(function (c) {
        if (state.selected.has(c.id)) pickedChips.push(c);
      });
    });
    if (pickedChips.length > 0) {
      root.appendChild(el('p', { class: 'ayur-section-sub', text: '2. 選んだ中で「とくに最近だけ・嫌な時期だけ強まる」もの（任意・最大3つ）' }));
      var spikeList = el('div', { class: 'ayur-chip-list' });
      pickedChips.forEach(function (chip) {
        var active = state.recent_spikes.has(chip.id);
        var mark = el('span', { class: 'ayur-chip-mark', text: active ? '✓' : '' });
        var btn = el('button', {
          type: 'button',
          class: 'ayur-chip-btn',
          'aria-pressed': active ? 'true' : 'false',
          onclick: function () {
            if (state.recent_spikes.has(chip.id)) {
              state.recent_spikes.delete(chip.id);
            } else if (state.recent_spikes.size < 3) {
              state.recent_spikes.add(chip.id);
            }
            saveDraft();
            var on = state.recent_spikes.has(chip.id);
            btn.setAttribute('aria-pressed', on ? 'true' : 'false');
            mark.textContent = on ? '✓' : '';
          }
        }, [mark, el('span', { text: chip.text })]);
        spikeList.appendChild(btn);
      });
      root.appendChild(spikeList);
    }

    root.appendChild(el('p', { class: 'ayur-section-sub', text: '3. これまでの体質診断や自己診断での感覚（任意・1つ選択）' }));
    var mGroup = el('div', { class: 'ayur-radio-group' });
    var mButtons = [];
    b7.meta_check.forEach(function (item) {
      var active = state.meta_check === item.id;
      var mark = el('span', { class: 'ayur-chip-mark', text: active ? '●' : '' });
      var btn = el('button', {
        type: 'button',
        class: 'ayur-chip-btn',
        'aria-pressed': active ? 'true' : 'false',
        onclick: function () {
          state.meta_check = state.meta_check === item.id ? '' : item.id;
          saveDraft();
          mButtons.forEach(function (entry) {
            var on = entry.id === state.meta_check;
            entry.btn.setAttribute('aria-pressed', on ? 'true' : 'false');
            entry.mark.textContent = on ? '●' : '';
          });
        }
      }, [mark, el('span', { text: item.text })]);
      mButtons.push({ id: item.id, btn: btn, mark: mark });
      mGroup.appendChild(btn);
    });
    root.appendChild(mGroup);

    root.appendChild(el('p', { class: 'ayur-section-sub', text: '4. 最近の外的要因（任意・複数選択可）' }));
    var eGroup = el('div', { class: 'ayur-chip-list' });
    b7.external_factors.forEach(function (item) {
      var active = state.external_factors.has(item.id);
      var mark = el('span', { class: 'ayur-chip-mark', text: active ? '✓' : '' });
      var btn = el('button', {
        type: 'button',
        class: 'ayur-chip-btn',
        'aria-pressed': active ? 'true' : 'false',
        onclick: function () {
          if (state.external_factors.has(item.id)) state.external_factors.delete(item.id);
          else state.external_factors.add(item.id);
          saveDraft();
          var on = state.external_factors.has(item.id);
          btn.setAttribute('aria-pressed', on ? 'true' : 'false');
          mark.textContent = on ? '✓' : '';
        }
      }, [mark, el('span', { text: item.text })]);
      eGroup.appendChild(btn);
    });
    root.appendChild(eGroup);

    root.appendChild(el('p', {
      class: 'pc-note',
      text: '現在の選択合計: ' + state.selected.size + '項目（テスト版のため決済は発生せず、そのまま全5章の鑑定書を生成します）'
    }));
  }

  function submitPreview() {
    var errBox = document.getElementById('ayur-error');
    var nextBtn = document.getElementById('ayur-next-btn');
    errBox.textContent = '';
    nextBtn.disabled = true;
    nextBtn.textContent = '出生図と設問から鑑定書を生成中...（約15〜30秒）';

    var payload = {
      language: 'ja',
      birth: {
        dob: state.birth.dob,
        tob: state.birth.tob_unknown ? '' : state.birth.tob,
        tob_unknown: Boolean(state.birth.tob_unknown),
        city: state.birth.city
      },
      selected_chips: Array.from(state.selected),
      recent_spikes: Array.from(state.recent_spikes).filter(function (id) { return state.selected.has(id); }),
      time_axis: state.time_axis,
      meta_check: state.meta_check,
      external_factors: Array.from(state.external_factors)
    };

    fetch('/api/ayur-preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (res) {
        if (!res.ok || !res.j || !res.j.report) {
          errBox.textContent = (res.j && res.j.message) || '入力内容を確認してください（生年月日・出生地は必須です）。';
          nextBtn.disabled = false;
          nextBtn.textContent = '鑑定書を生成する（全5章）';
          return;
        }
        try {
          sessionStorage.setItem(STORAGE_RESULT_KEY, JSON.stringify(res.j));
        } catch (e) { /* ignore */ }
        location.href = '/ja/ayur-result';
      })
      .catch(function () {
        errBox.textContent = '通信エラーが発生しました。時間をおいてお試しください。';
        nextBtn.disabled = false;
        nextBtn.textContent = '鑑定書を生成する（全5章）';
      });
  }

  function init() {
    restoreDraft();
    var prevBtn = document.getElementById('ayur-prev-btn');
    var nextBtn = document.getElementById('ayur-next-btn');
    var errBox = document.getElementById('ayur-error');

    prevBtn.addEventListener('click', function () {
      if (state.step > 0) { state.step -= 1; render({ scrollTop: true }); }
    });

    nextBtn.addEventListener('click', function () {
      errBox.textContent = '';
      if (state.step === 0) {
        if (!state.birth.dob || !state.birth.city.trim()) {
          errBox.textContent = '生年月日と出生地を入力してください。';
          return;
        }
        if (!state.birth.tob_unknown && !state.birth.tob) {
          errBox.textContent = '出生時刻を入力するか、「出生時刻が分からない」にチェックを入れてください。';
          return;
        }
      }
      if (state.step < 7) {
        state.step += 1;
        render({ scrollTop: true });
      } else {
        submitPreview();
      }
    });

    fetch('/api/ayur-questions')
      .then(function (r) { return r.json(); })
      .then(function (q) {
        state.questions = q;
        render();
      })
      .catch(function () {
        errBox.textContent = '設問の読み込みに失敗しました。再読み込みしてください。';
      });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
