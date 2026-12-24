(function () {
  'use strict';

  var STORAGE_RESULT_KEY = 'lj_ayur_result_v1';
  var STORAGE_FEEDBACK_KEY = 'lj_ayur_feedback_v1';
  var votes = {};
  var satisfaction = null;

  try {
    var savedFb = JSON.parse(sessionStorage.getItem(STORAGE_FEEDBACK_KEY) || 'null');
    if (savedFb && typeof savedFb === 'object') {
      if (savedFb.votes && typeof savedFb.votes === 'object') votes = savedFb.votes;
      if (typeof savedFb.satisfaction === 'number') satisfaction = savedFb.satisfaction;
    }
  } catch (e) { /* ignore */ }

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

  function renderEmpty(root) {
    root.innerHTML = '';
    root.appendChild(el('div', { class: 'ayur-conclusion-card' }, [
      el('p', { class: 'ayur-conclusion-kicker', text: 'TEST PREVIEW' }),
      el('h2', { class: 'ayur-conclusion-title', text: 'まだ回答データがありません' }),
      el('p', { text: '回答フォームから入力して確認するか、サンプルデータ（1970-01-09 13:31 東京都千代田区）で4章レポートの構成を確認できます。' }),
      el('div', { class: 'ayur-vote-row' }, [
        el('a', { class: 'ayur-btn-primary', href: '/ja/ayur-check', style: 'text-align:center;text-decoration:none;', text: '回答フォームへ進む' }),
        el('button', {
          type: 'button',
          class: 'ayur-btn-secondary',
          text: 'サンプル結果を表示',
          onclick: loadSample
        })
      ])
    ]));
  }

  function loadSample() {
    var root = document.getElementById('ayur-result-root');
    root.innerHTML = '<p>サンプル結果を読み込み中...</p>';
    fetch('/api/ayur-preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sample: true })
    })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (data && data.report) {
          renderReport(root, data);
        }
      });
  }

  function renderReport(root, payload) {
    var r = payload.report;
    var meta = payload.meta || {};
    var cc = r.conclusion_card || {};
    var ch1 = r.chapter1_blueprint || {};
    var ch2 = r.chapter2_current || {};
    var ch3 = r.chapter3_gap || {};
    var ch4 = r.chapter4_next || {};

    root.innerHTML = '';

    // 印刷・再チェックボタン
    root.appendChild(el('div', { class: 'ayur-result-actions' }, [
      el('a', { class: 'ayur-btn-secondary', href: '/ja/ayur-check', style: 'text-decoration:none;', text: '回答をやり直す' }),
      el('button', {
        type: 'button',
        class: 'ayur-btn-secondary',
        text: '印刷 / PDF保存',
        onclick: function () { window.print(); }
      })
    ]));

    // 結論カード
    var flagUl = el('ul', { class: 'ayur-flag-list' });
    (cc.flags || []).forEach(function (f) { flagUl.appendChild(el('li', { text: f })); });

    var sourceLabel = meta.report_source === 'gemini'
      ? '個別AI鑑定生成'
      : (meta.report_source === 'sample' ? 'サンプル表示' : '構造化フォールバック');
    var cardNodes = [
      el('p', { class: 'ayur-conclusion-kicker', text: '結論カード（' + sourceLabel + '）｜' + (meta.dob || '') + ' ' + (meta.tob || '') + ' ' + (meta.city || '') }),
      el('h2', { class: 'ayur-conclusion-title', text: cc.vessel_title || '' }),
      el('p', {}, [el('strong', { text: 'いまの動き：' }), cc.current_motion || '']),
      el('p', { text: cc.state_summary || '' }),
      flagUl,
      el('p', {}, [el('strong', { text: '時期の風：' }), cc.season_wind || ''])
    ];
    if (cc.tob_unknown_note) {
      cardNodes.push(el('p', { class: 'pc-note', text: cc.tob_unknown_note }));
    }
    root.appendChild(el('section', { class: 'ayur-conclusion-card' }, cardNodes));

    // 第1章
    var sec1 = el('section', { class: 'ayur-chapter' }, [
      el('h2', { text: ch1.title || '第1章｜宿命' }),
      el('div', { class: 'ayur-callout', text: ch1.lead || '' })
    ]);
    (ch1.paragraphs || []).forEach(function (p) { sec1.appendChild(el('p', { text: p })); });
    root.appendChild(sec1);

    // 第2章
    var sec2 = el('section', { class: 'ayur-chapter' }, [
      el('h2', { text: ch2.title || '第2章｜現在地' }),
      el('div', { class: 'ayur-callout', text: ch2.one_rule || '' }),
      el('p', {}, [el('strong', { text: '日常の1コマ：' }), ch2.scene || '']),
      el('p', {}, [el('strong', { text: '基準点補正と維持コスト：' }), ch2.baseline_correction || ''])
    ]);
    (ch2.paragraphs || []).forEach(function (p) { sec2.appendChild(el('p', { text: p })); });
    root.appendChild(sec2);

    // 第3章
    var gf = ch3.gap_four || {};
    var gapGrid = el('div', { class: 'ayur-gap-grid' }, [
      el('div', { class: 'ayur-gap-item' }, [el('b', { text: '抑えられている力' }), gf.suppressed || '']),
      el('div', { class: 'ayur-gap-item' }, [el('b', { text: '濃く出ている動き' }), gf.amplified || '']),
      el('div', { class: 'ayur-gap-item' }, [el('b', { text: 'まだ眠っている側面' }), gf.dormant || '']),
      el('div', { class: 'ayur-gap-item' }, [el('b', { text: 'ずっと重なっている軸' }), gf.aligned || ''])
    ]);
    var chainOl = el('ol');
    (ch3.exhaustion_chain || []).forEach(function (step) { chainOl.appendChild(el('li', { text: step })); });

    var hypBox = el('div', { class: 'ayur-hyp-box' }, [
      el('h3', { style: 'margin:0 0 6px;color:#5c3a21;border:0;padding:0;', text: '回答には書いていない、星からの先読み仮説（答え合わせ）' }),
      el('p', { style: 'margin:0 0 8px;font-size:0.96rem;', text: '出生図と時期の流れから導いた4つの仮説です。それぞれ「あってる／少し違う／まだ分からない」で答え合わせできます。' })
    ]);

    var voteDefs = [
      { id: 'match', label: 'あってる' },
      { id: 'partial', label: '少し違う' },
      { id: 'unknown', label: 'まだ分からない' }
    ];
    (ch3.hypotheses || []).forEach(function (h, idx) {
      var row = el('div', { class: 'ayur-vote-row' });
      voteDefs.forEach(function (vd) {
        var b = el('button', {
          type: 'button',
          class: 'ayur-vote-btn',
          'aria-pressed': votes[h.type] === vd.id ? 'true' : 'false',
          text: vd.label,
          onclick: function () {
            votes[h.type] = vd.id;
            Array.prototype.forEach.call(row.querySelectorAll('button'), function (btn, i) {
              btn.setAttribute('aria-pressed', voteDefs[i].id === vd.id ? 'true' : 'false');
            });
          }
        });
        row.appendChild(b);
      });
      hypBox.appendChild(el('div', { class: 'ayur-hyp-card' }, [
        el('h4', { text: '仮説 ' + (idx + 1) + '｜' + (h.title || '') }),
        el('p', { style: 'margin:0;', text: h.body || '' }),
        row
      ]));
    });

    root.appendChild(el('section', { class: 'ayur-chapter' }, [
      el('h2', { text: ch3.title || '第3章｜ギャップ' }),
      gapGrid,
      el('h3', { text: '消耗連鎖マップ' }),
      chainOl,
      hypBox
    ]));

    // 第4章
    var ngUl = el('ul');
    (ch4.no_need_cares || []).forEach(function (c) { ngUl.appendChild(el('li', { text: c })); });
    var tc = ch4.tool_catalog || {};
    var tcGrid = el('div', { class: 'ayur-gap-grid' }, [
      el('div', { class: 'ayur-gap-item' }, [el('b', { text: '体質工学の手札' }), tc.constitution || '']),
      el('div', { class: 'ayur-gap-item' }, [el('b', { text: '空間五感工学の手札' }), tc.sensory_space || '']),
      el('div', { class: 'ayur-gap-item' }, [el('b', { text: '対人境界線工学の手札' }), tc.boundaries || '']),
      el('div', { class: 'ayur-gap-item' }, [el('b', { text: '占星術×配置換えの手札' }), tc.astro_reposition || ''])
    ]);

    var tbody = el('tbody');
    (ch4.before_after || []).forEach(function (row) {
      tbody.appendChild(el('tr', {}, [
        el('th', { text: row.domain || '' }),
        el('td', { text: row.before || '' }),
        el('td', { text: row.after || '' })
      ]));
    });
    var baTable = el('table', { class: 'ayur-ba-table' }, [
      el('thead', {}, [el('tr', {}, [
        el('th', { text: '領域' }),
        el('th', { text: 'Before' }),
        el('th', { text: '現実的な After' })
      ])]),
      tbody
    ]);

    var sec4Nodes = [
      el('h2', { text: ch4.title || '第4章｜今後' }),
      el('p', { text: ch4.dasha_forecast || '' }),
      el('h3', { text: 'やらなくていい定番ケア（免罪符）' }),
      ngUl,
      el('h3', { text: '専門4軸の手札カタログ（気が向いた時だけ）' }),
      tcGrid,
      el('h3', { text: '現実的な Before → After' }),
      baTable
    ];
    if (r.oil_safety_note) {
      sec4Nodes.push(el('p', { class: 'pc-note', text: r.oil_safety_note }));
    }
    root.appendChild(el('section', { class: 'ayur-chapter' }, sec4Nodes));

    // 腹落ち度＋送信
    var scoreRow = el('div', { class: 'ayur-score-row' });
    [1, 2, 3, 4, 5].forEach(function (n) {
      var sb = el('button', {
        type: 'button',
        class: 'ayur-score-btn',
        'aria-pressed': satisfaction === n ? 'true' : 'false',
        text: String(n),
        onclick: function () {
          satisfaction = n;
          Array.prototype.forEach.call(scoreRow.querySelectorAll('button'), function (btn, idx) {
            btn.setAttribute('aria-pressed', (idx + 1) === n ? 'true' : 'false');
          });
        }
      });
      scoreRow.appendChild(sb);
    });
    var fbMsg = el('p', { style: 'margin:10px 0 0;font-weight:700;color:#5c3a21;' });
    var sendBtn = el('button', {
      type: 'button',
      class: 'ayur-btn-primary',
      style: 'width:100%;',
      text: '答え合わせ・腹落ち度を送信する（匿名）',
      onclick: function () {
        var list = Object.keys(votes).map(function (t) { return { type: t, vote: votes[t] }; });
        if (!list.length && !satisfaction) {
          fbMsg.textContent = '仮説の3択か、腹落ち度（1〜5）のどちらかを選んでください。';
          return;
        }
        sendBtn.disabled = true;
        fetch('/api/ayur-feedback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ hypothesis_feedback: list, satisfaction_score: satisfaction })
        })
          .then(function (res) { return res.json(); })
          .then(function (j) {
            if (j && j.ok) {
              try {
                sessionStorage.setItem(STORAGE_FEEDBACK_KEY, JSON.stringify({ votes: votes, satisfaction: satisfaction }));
              } catch (e) { /* ignore */ }
              fbMsg.textContent = j.persisted
                ? '匿名フィードバックを保存しました。ありがとうございます。'
                : 'テストモードで受付確認しました（本番DB未接続のためサーバー保存はされず、このブラウザ内にのみ一時保持されます）。';
            } else {
              fbMsg.textContent = '送信に失敗しました。';
            }
            sendBtn.disabled = false;
          })
          .catch(function () {
            fbMsg.textContent = '通信エラーが発生しました。';
            sendBtn.disabled = false;
          });
      }
    });

    root.appendChild(el('section', { class: 'ayur-feedback-box' }, [
      el('h3', { style: 'margin:0 0 6px;color:#5c3a21;border:0;padding:0;', text: '全体の腹落ち度（任意・1〜5）' }),
      el('p', { style: 'margin:0;font-size:0.95rem;', text: '1 = あまりピンとこない ／ 5 = かなり腑に落ちた（個人情報は保存されません）' }),
      scoreRow,
      sendBtn,
      fbMsg
    ]));

    // 必須免責フッター
    root.appendChild(el('p', {
      class: 'ayur-disclaimer',
      text: r.footer || '本レポートは伝統的なアーユルヴェーダとインド占星術の枠組みによる自己理解・セルフケア傾向の読み物であり、医療上の診断・治療ではありません。'
    }));
  }

  function init() {
    var root = document.getElementById('ayur-result-root');
    if (!root) return;
    var params = new URLSearchParams(window.location.search || '');
    if (params.get('sample') === '1') {
      loadSample();
      return;
    }
    try {
      var raw = sessionStorage.getItem(STORAGE_RESULT_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && parsed.report) {
          renderReport(root, parsed);
          return;
        }
      }
    } catch (e) { /* ignore */ }
    renderEmpty(root);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
