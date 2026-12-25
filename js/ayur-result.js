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

  function appendRichParagraphs(parent, text) {
    if (!text) return;
    String(text).split(/\n+/).forEach(function (chunk) {
      var t = chunk.trim();
      if (t) parent.appendChild(el('p', { text: t }));
    });
  }

  function appendSubSection(parent, heading, text) {
    if (!text) return;
    parent.appendChild(el('h3', { text: heading }));
    appendRichParagraphs(parent, text);
  }

  function renderReport(root, payload) {
    var r = payload.report;
    var meta = payload.meta || {};
    var cc = r.conclusion_card || {};
    var ch1 = r.chapter1_blueprint || {};
    var ch2 = r.chapter2_current || {};
    var ch3 = r.chapter3_gap || {};
    var ch4 = r.chapter4_next || {};
    var ch5 = r.chapter5_life || {};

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
      ? '個別AI鑑定生成' + (meta.ai_parts_ok ? '（' + meta.ai_parts_ok + '/' + (meta.ai_parts_total || 5) + '章）' : '')
      : (meta.report_source === 'sample' ? 'サンプル表示' : '構造化フォールバック');
    var charBadge = meta.char_count ? '｜約' + meta.char_count.toLocaleString() + '文字' : '';
    var cardNodes = [
      el('p', { class: 'ayur-conclusion-kicker', text: '結論カード（' + sourceLabel + charBadge + '）｜' + (meta.dob || '') + ' ' + (meta.tob || '') + ' ' + (meta.city || '') }),
      el('h2', { class: 'ayur-conclusion-title', text: cc.vessel_title || '' })
    ];
    if (cc.core_insight) {
      cardNodes.push(el('div', { class: 'ayur-callout', text: cc.core_insight }));
    }
    cardNodes.push(
      el('p', {}, [el('strong', { text: 'いまの動き：' }), cc.current_motion || '']),
      el('p', { text: cc.state_summary || '' }),
      flagUl,
      el('p', {}, [el('strong', { text: '時期の風：' }), cc.season_wind || ''])
    );
    if (cc.tob_unknown_note) {
      cardNodes.push(el('p', { class: 'pc-note', text: cc.tob_unknown_note }));
    }
    root.appendChild(el('section', { class: 'ayur-conclusion-card' }, cardNodes));

    // 第1章
    var sec1 = el('section', { class: 'ayur-chapter' }, [
      el('h2', { text: ch1.title || '第1章｜宿命と設計図' }),
      el('div', { class: 'ayur-callout', text: ch1.lead || '' })
    ]);
    appendSubSection(sec1, '出生図が示す生まれつきの器と神経設計', ch1.astro_roots);
    appendSubSection(sec1, '本人が気づきにくい「根っこの構造」', ch1.hidden_architecture);
    appendSubSection(sec1, 'この器の武器と、エネルギーが漏れやすい落とし穴', ch1.strengths_and_traps);
    if (Array.isArray(ch1.planet_dosha_map) && ch1.planet_dosha_map.length) {
      sec1.appendChild(el('h3', { text: '惑星×ドーシャ負荷マップ（出生図の負荷点と回復拠点）' }));
      var pdmList = el('div', { class: 'ayur-tool-list' });
      ch1.planet_dosha_map.forEach(function (item) {
        var nodes = [
          el('div', { class: 'ayur-tool-head' }, [
            el('h4', { text: item.planet || '' }),
            item.dosha_nature ? el('span', { class: 'ayur-planet-dosha', text: item.dosha_nature }) : null
          ])
        ];
        if (item.load_tendency) {
          nodes.push(el('div', { class: 'ayur-tool-row ayur-tool-row-avoid' }, [
            el('span', { class: 'ayur-tool-tag ayur-tool-tag-avoid', text: '負荷が集まりやすい傾向' }),
            el('p', { text: item.load_tendency })
          ]));
        }
        if (item.recovery_anchor) {
          nodes.push(el('div', { class: 'ayur-tool-row ayur-tool-row-main' }, [
            el('span', { class: 'ayur-tool-tag ayur-tool-tag-main', text: '強み・回復の拠点' }),
            el('p', { text: item.recovery_anchor })
          ]));
        }
        pdmList.appendChild(el('div', { class: 'ayur-tool-card' }, nodes));
      });
      sec1.appendChild(pdmList);
    }
    (ch1.paragraphs || []).forEach(function (p) { appendRichParagraphs(sec1, p); });
    root.appendChild(sec1);

    // 第2章
    var sec2 = el('section', { class: 'ayur-chapter' }, [
      el('h2', { text: ch2.title || '第2章｜現在地と根っこの原因' }),
      el('div', { class: 'ayur-callout', text: ch2.one_rule || '' })
    ]);
    appendSubSection(sec2, '日常の現場の裏側で起きている連動', ch2.scene);
    appendSubSection(sec2, '本人が見落としやすい「根っこの原因」', ch2.root_cause);
    appendSubSection(sec2, '基準点補正と無意識の維持コスト', ch2.baseline_correction);
    appendSubSection(sec2, '今の時期の風（ダシャー）と外的要因の重なり', ch2.dasha_and_external);
    (ch2.paragraphs || []).forEach(function (p) { appendRichParagraphs(sec2, p); });
    root.appendChild(sec2);

    // 第3章
    var gf = ch3.gap_four || {};
    var gapGrid = el('div', { class: 'ayur-gap-grid' }, [
      el('div', { class: 'ayur-gap-item' }, [el('b', { text: '抑えられている力' }), gf.suppressed || '']),
      el('div', { class: 'ayur-gap-item' }, [el('b', { text: '濃く出ている動き' }), gf.amplified || '']),
      el('div', { class: 'ayur-gap-item' }, [el('b', { text: 'まだ眠っている側面' }), gf.dormant || '']),
      el('div', { class: 'ayur-gap-item' }, [el('b', { text: 'ずっと重なっている軸' }), gf.aligned || ''])
    ]);
    var chainOl = el('ol', { class: 'ayur-chain-list' });
    (ch3.exhaustion_chain || []).forEach(function (step, idx) {
      chainOl.appendChild(el('li', { class: 'ayur-chain-item' }, [
        el('span', { class: 'ayur-chain-num', text: String(idx + 1) }),
        el('span', { class: 'ayur-chain-text', text: step })
      ]));
    });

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

    // 第4章（あなたの取扱説明書）
    var hb = ch4.handbook || ch4.tool_catalog || {};
    var hbDefs = [
      { key: 'constitution', num: '指針 01', label: '体質と古典性質（グナ）の相性' },
      { key: 'food_digestion', num: '指針 02', label: '食・消化力（アグニ）と六味の相性' },
      { key: 'sensory_space', num: '指針 03', label: '空間・五感と環境条件' },
      { key: 'boundaries', num: '指針 04', label: '対人・仕事の距離感と境界線' },
      { key: 'astro_reposition', num: '指針 05', label: '星回り×立ち位置の選び方' }
    ];
    var hbList = el('div', { class: 'ayur-tool-list' });
    hbDefs.forEach(function (def) {
      var item = hb[def.key];
      if (!item) return;
      var cardNodes = [
        el('div', { class: 'ayur-tool-head' }, [
          el('span', { class: 'ayur-tool-badge', text: def.num }),
          el('h4', { text: def.label })
        ])
      ];
      if (typeof item === 'string') {
        cardNodes.push(el('p', { class: 'ayur-tool-action', text: item }));
      } else {
        var landmine = item.landmine || item.avoid || item.trigger || '';
        var principle = item.classical_principle || item.why || item.action || '';
        var rule = item.decision_rule || '';
        if (landmine) {
          cardNodes.push(el('div', { class: 'ayur-tool-row ayur-tool-row-avoid' }, [
            el('span', { class: 'ayur-tool-tag ayur-tool-tag-avoid', text: '乱れやすい地雷・悪化条件' }),
            el('p', { text: landmine })
          ]));
        }
        if (principle) {
          cardNodes.push(el('div', { class: 'ayur-tool-row' }, [
            el('span', { class: 'ayur-tool-tag', text: '古典アーユルヴェーダ×出生図の性質相性' }),
            el('p', { text: principle })
          ]));
        }
        if (rule) {
          cardNodes.push(el('div', { class: 'ayur-tool-row ayur-tool-row-main' }, [
            el('span', { class: 'ayur-tool-tag ayur-tool-tag-main', text: '迷った時の判断基準' }),
            el('p', { text: rule })
          ]));
        }
      }
      hbList.appendChild(el('div', { class: 'ayur-tool-card' }, cardNodes));
    });

    var shifts = Array.isArray(ch4.perspective_shifts) ? ch4.perspective_shifts : (ch4.before_after || []);
    var psList = el('div', { class: 'ayur-ba-cards' });
    shifts.forEach(function (row) {
      var nodes = [
        el('h4', { class: 'ayur-ba-domain', text: row.domain || '' }),
        el('div', { class: 'ayur-ba-step ayur-ba-before' }, [
          el('span', { class: 'ayur-ba-label', text: 'これまでの誤解' }),
          el('p', { text: row.old_view || row.before || '' })
        ]),
        el('div', { class: 'ayur-ba-step ayur-ba-after' }, [
          el('span', { class: 'ayur-ba-label', text: '構造から見た本来の解釈' }),
          el('p', { text: row.structural_view || row.after || '' })
        ])
      ];
      psList.appendChild(el('div', { class: 'ayur-ba-card' }, nodes));
    });

    var sec4Nodes = [
      el('h2', { text: ch4.title || '第4章｜あなたの取扱説明書' }),
      el('h3', { text: '5領域の取扱説明書（地雷・性質相性・判断基準）' }),
      hbList,
      el('h3', { text: '自己解釈の転換（これまでの誤解 → 構造から見た本来の解釈）' }),
      psList
    ];
    if (r.oil_safety_note) {
      sec4Nodes.push(el('p', { class: 'pc-note', text: r.oil_safety_note }));
    }
    root.appendChild(el('section', { class: 'ayur-chapter' }, sec4Nodes));

    // 第5章（今後の生き方と中長期ロードマップ）
    if (ch5 && (ch5.dasha_forecast || ch5.life_direction || ch5.energy_allocation || ch5.closing_message)) {
      var sec5 = el('section', { class: 'ayur-chapter' }, [
        el('h2', { text: ch5.title || '第5章｜今後の生き方と中長期ロードマップ' })
      ]);
      appendSubSection(sec5, 'ダシャー切替予報（これからの中長期の風向き）', ch5.dasha_forecast);
      if (Array.isArray(ch5.energy_timeline) && ch5.energy_timeline.length) {
        sec5.appendChild(el('h3', { text: '今後3〜5年の時期別エネルギー予報（ダシャー年表）' }));
        var tlList = el('div', { class: 'ayur-timeline-list' });
        ch5.energy_timeline.forEach(function (row) {
          var tlNodes = [
            el('div', { class: 'ayur-timeline-head' }, [
              el('span', { class: 'ayur-timeline-period', text: row.period || '' }),
              row.stance ? el('span', { class: 'ayur-timeline-stance', text: row.stance }) : null
            ]),
            el('div', { class: 'ayur-timeline-sub' }, [
              el('strong', { text: row.dasha_label || '' }),
              row.dosha_wind ? el('span', { text: ' ／ ' + row.dosha_wind }) : null
            ]),
            el('p', { class: 'ayur-timeline-body', text: row.guidance || '' })
          ];
          tlList.appendChild(el('div', { class: 'ayur-timeline-card' }, tlNodes));
        });
        sec5.appendChild(tlList);
      }
      appendSubSection(sec5, '今後の生き方の軸（働き方・暮らし方・人間関係の設計）', ch5.life_direction);
      appendSubSection(sec5, '力を注ぐべき領域と、手放してよい役割', ch5.energy_allocation);
      if (ch5.closing_message) {
        sec5.appendChild(el('div', { class: 'ayur-callout', text: ch5.closing_message }));
      }
      root.appendChild(sec5);
    }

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
