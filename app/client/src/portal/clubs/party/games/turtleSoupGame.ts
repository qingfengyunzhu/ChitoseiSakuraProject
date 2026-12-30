import {
  escapeHtml,
  PARTY_ICONS,
  PRESET_SOUPS,
  type PartyRoomSnapshot,
} from "../types";

export interface SoupGameDraftState {
  quota: number;
  surface: string;
  truth: string;
  proposal: string;
  endTruth: string;
  endingPromptOpen: boolean;
  presetIdx: number;
}

export interface SoupGameRenderContext {
  body: HTMLElement;
  state: PartyRoomSnapshot;
  myQq: string;
  isAdmin: boolean;
  draft: SoupGameDraftState;
  localSoupEndsAt: number;
  dispatchAction: (payload: Record<string, unknown>) => Promise<void>;
  showToast: (text: string) => void;
  rerender: () => void;
}

export function renderTurtleSoupGame(ctx: SoupGameRenderContext): void {
  const {
    body,
    state: st,
    myQq,
    isAdmin,
    draft,
    localSoupEndsAt,
    dispatchAction,
    showToast,
    rerender,
  } = ctx;

  const soup = st.soup;
  const presOnline = st.players.find((p) => p.qq === soup.presenterQq);
  const presName = presOnline?.nickname || soup.presenterNickname || "待定";
  const amPresenter = soup.presenterQq === myQq;
  const isHost = st.hostQq === myQq;
  const canManage = amPresenter || isHost || isAdmin;
  // Allow host/admin to take over answering if original presenter went offline
  const canAnswer = amPresenter || (!soup.presenterOnline && (isHost || isAdmin));

  if (soup.stage === "setup") {
    if (amPresenter) {
      body.innerHTML = `
        <div class="party-section-head">
          <h3 class="party-section-title">${PARTY_ICONS.soup}<span>海龟汤 · 开局</span></h3>
          <button type="button" class="nga-ghost-btn party-btn-compact" id="party-soup-preset">抽预设汤</button>
        </div>

        <div class="party-sub-card">
          <div class="party-inline-actions">
            <strong class="party-card-label">问题上限：</strong>
            <input id="party-soup-quota" type="number" min="1" max="99" class="party-input party-input-num" value="${draft.quota}" />
            <button type="button" class="nga-ghost-btn party-btn-compact" data-sq="10">10 题</button>
            <button type="button" class="nga-ghost-btn party-btn-compact" data-sq="15">15 题</button>
            <button type="button" class="nga-ghost-btn party-btn-compact" data-sq="20">20 题</button>
          </div>

          <div class="party-field">
            <label class="party-card-label" for="party-soup-surface">汤面（全员可见）</label>
            <textarea id="party-soup-surface" rows="3" class="party-textarea" placeholder="填写海龟汤汤面…">${escapeHtml(draft.surface)}</textarea>
          </div>

          <div class="party-field">
            <label class="party-muted" for="party-soup-truth">汤底备忘（选填，仅出题人可见）</label>
            <textarea id="party-soup-truth" rows="2" class="party-textarea" placeholder="选填，结束时也可临时补充…">${escapeHtml(draft.truth)}</textarea>
          </div>

          <div class="party-inline-actions">
            <button type="button" class="nga-primary-btn" id="party-soup-start">发布汤面</button>
          </div>
        </div>
      `;

      const qInp = body.querySelector<HTMLInputElement>("#party-soup-quota")!;
      const sInp = body.querySelector<HTMLTextAreaElement>("#party-soup-surface")!;
      const tInp = body.querySelector<HTMLTextAreaElement>("#party-soup-truth")!;

      qInp.addEventListener("input", () => {
        draft.quota = Math.max(1, Math.min(99, Number(qInp.value) || 15));
      });
      sInp.addEventListener("input", () => {
        draft.surface = sInp.value;
      });
      tInp.addEventListener("input", () => {
        draft.truth = tInp.value;
      });

      body.querySelectorAll<HTMLButtonElement>("[data-sq]").forEach((btn) => {
        btn.addEventListener("click", () => {
          draft.quota = Number(btn.dataset.sq) || 15;
          qInp.value = String(draft.quota);
        });
      });

      body.querySelector("#party-soup-preset")?.addEventListener("click", () => {
        const item = PRESET_SOUPS[draft.presetIdx % PRESET_SOUPS.length];
        draft.presetIdx += 1;
        draft.surface = item.surface;
        draft.truth = item.truth;
        sInp.value = item.surface;
        tInp.value = item.truth;
      });

      body.querySelector("#party-soup-start")?.addEventListener("click", () => {
        draft.endingPromptOpen = false;
        draft.endTruth = "";
        void dispatchAction({
          action: "soup_start",
          maxQuestions: draft.quota,
          surface: draft.surface,
          truth: draft.truth,
        });
      });
    } else {
      body.innerHTML = `
        <div class="party-dice-result">
          <strong>${soup.presenterQq ? `等待 ${escapeHtml(presName)} 发布汤面…` : "房主空缺，点击顶栏「我当房主」出汤"}</strong>
        </div>
      `;
    }
    return;
  }

  const asked = soup.history.length;
  const remQ = Math.max(0, soup.maxQuestions - asked);

  let interactionHtml = "";
  if (soup.stage === "ended") {
    interactionHtml = `
      <div class="party-sub-card party-soup-ended-card">
        <strong class="party-soup-ended-title">本局已结束</strong>
        <div>${soup.truth ? `<strong>汤底：</strong>${escapeHtml(soup.truth)}` : "出题人未填写汤底文本"}</div>
      </div>
    `;
  } else if (soup.subStage === "voting_q" && soup.pendingQ) {
    const pq = soup.pendingQ;
    const remMs = Math.max(0, localSoupEndsAt - Date.now());
    const pct = Math.min(100, (remMs / 10000) * 100);
    interactionHtml = `
      <div class="party-sub-card">
        <div class="party-section-head">
          <strong class="party-card-label">问题表决（需 ${pq.requiredYes}/${pq.guesserCount} 同意）</strong>
          <span class="party-mini-chip done" id="party-soup-timer-num">${(remMs / 1000).toFixed(1)}s</span>
        </div>
        <div class="party-progress-track">
          <div class="party-progress-fill" id="party-soup-timer-bar" style="width:${pct}%;"></div>
        </div>
        <div class="party-soup-quote">
          ${escapeHtml(pq.proposerNickname)}：「${escapeHtml(pq.text)}」
        </div>
        <div class="party-section-head">
          <span class="party-muted">同意 ${pq.yesCount}/${pq.requiredYes}</span>
          ${
            amPresenter
              ? `<span class="party-muted">等待答题方表决…</span>`
              : `
              <div class="party-inline-actions">
                <button type="button" class="party-ans-btn party-ans-yes" id="party-soup-v-yes">同意${pq.myVote === "yes" ? " ✓" : ""}</button>
                <button type="button" class="party-ans-btn party-ans-no" id="party-soup-v-no">不同意${pq.myVote === "no" ? " ✓" : ""}</button>
              </div>
            `
          }
        </div>
      </div>
    `;
  } else if (soup.subStage === "awaiting_ans" && soup.pendingQ) {
    const pq = soup.pendingQ;
    interactionHtml = `
      <div class="party-sub-card">
        <span class="party-muted">第 ${asked + 1} 题 · ${escapeHtml(pq.proposerNickname)}${!soup.presenterOnline && canAnswer ? "（原出题人离线，由房主代答）" : ""}</span>
        <div class="party-soup-quote">「${escapeHtml(pq.text)}」</div>
        ${
          canAnswer
            ? `
            <div class="party-ans-btns">
              <button type="button" class="party-ans-btn party-ans-yes" data-soup-ans="yes">是</button>
              <button type="button" class="party-ans-btn party-ans-no" data-soup-ans="no">否</button>
              <button type="button" class="party-ans-btn party-ans-irr" data-soup-ans="irrelevant">无关</button>
            </div>
          `
            : `<span class="party-muted">等待出题人作答…</span>`
        }
      </div>
    `;
  } else {
    const rejNotice = soup.lastRejectMsg
      ? `<div class="party-muted">${escapeHtml(soup.lastRejectMsg)}</div>`
      : "";
    if (remQ <= 0) {
      interactionHtml = `
        <div class="party-sub-card">
          ${rejNotice}
          <strong class="party-warn-text">问题额度已用完（${soup.maxQuestions} 题）</strong>
        </div>
      `;
    } else if (amPresenter) {
      interactionHtml = `
        <div class="party-sub-card">
          ${rejNotice}
          <span class="party-muted">等待答题方提问（剩余 ${remQ} 题）</span>
        </div>
      `;
    } else {
      interactionHtml = `
        <div class="party-sub-card">
          ${rejNotice}
          <div class="party-soup-propose-row">
            <input id="party-soup-proposal" type="text" maxlength="240" class="party-input" value="${escapeHtml(draft.proposal)}" placeholder="输入问题（需 ${soup.requiredYes} 人 10 秒内同意）" />
            <button type="button" class="nga-primary-btn" id="party-soup-propose-btn">提问</button>
          </div>
        </div>
      `;
    }
  }

  const historyHtml =
    soup.history.length === 0
      ? `<div class="party-muted">暂无问答记录</div>`
      : `<div class="party-q-list">
          ${soup.history
            .map((h) => {
              const cls =
                h.ans === "yes" ? "is-yes" : h.ans === "no" ? "is-no" : "is-irrelevant";
              const label = h.ans === "yes" ? "是" : h.ans === "no" ? "否" : "无关";
              return `
                <div class="party-q-row ${cls}">
                  <div class="party-q-content">
                    <div class="party-muted">#${h.num} · ${escapeHtml(h.proposerNickname)}</div>
                    <strong class="party-q-text">${escapeHtml(h.text)}</strong>
                  </div>
                  <span class="party-q-badge">${label}</span>
                </div>
              `;
            })
            .join("")}
        </div>`;

  let footerBlock = "";
  if (canManage) {
    if (soup.stage === "playing") {
      footerBlock = `
        <div class="party-inline-actions">
          <button type="button" class="nga-ghost-btn party-btn-compact" id="party-soup-add5">+5 题</button>
          <button type="button" class="nga-ghost-btn party-btn-compact" id="party-soup-end-trigger">结束并公布汤底</button>
        </div>
        ${
          draft.endingPromptOpen
            ? `
          <div class="party-sub-card">
            <label class="party-card-label" for="party-soup-end-truth">填写或补充汤底（可留空直接结束）</label>
            <textarea id="party-soup-end-truth" rows="2" class="party-textarea" placeholder="输入汤底真相…">${escapeHtml(draft.endTruth || soup.truth)}</textarea>
            <div class="party-inline-actions">
              <button type="button" class="nga-primary-btn" id="party-soup-end-confirm">确认结束</button>
              <button type="button" class="nga-ghost-btn" id="party-soup-end-cancel">取消</button>
            </div>
          </div>
        `
            : ""
        }
      `;
    } else {
      footerBlock = `
        <div class="party-inline-actions">
          <button type="button" class="nga-primary-btn" id="party-soup-next-rot">${st.hostMode === "rotate" ? "下一局（轮换房主）" : "下一局（让出房主）"}</button>
          <button type="button" class="nga-ghost-btn" id="party-soup-next-keep">继续出汤</button>
        </div>
      `;
    }
  } else if (soup.stage === "ended" && st.hostMode === "volunteer") {
    footerBlock = `<div class="party-inline-actions"><button type="button" class="nga-primary-btn" id="party-soup-vol-next">我来出下一局</button></div>`;
  }

  body.innerHTML = `
    <div class="party-section-head">
      <h3 class="party-section-title">${PARTY_ICONS.soup}<span>海龟汤 · ${escapeHtml(presName)}${!soup.presenterOnline && soup.stage === "playing" ? "（离线）" : ""}</span></h3>
      <span class="party-mini-chip done">${asked} / ${soup.maxQuestions} 题</span>
    </div>

    <div class="party-sub-card">
      <div class="party-soup-surface">${escapeHtml(soup.surface)}</div>
      ${
        amPresenter && soup.truth && !soup.truthRevealed
          ? `<div class="party-muted">汤底备忘：${escapeHtml(soup.truth)}</div>`
          : ""
      }
    </div>

    ${interactionHtml}

    <div class="party-stack-sm">
      <strong class="party-card-label">问答记录（绿=是 · 红=否 · 灰=无关）</strong>
      ${historyHtml}
    </div>

    ${footerBlock}
  `;

  const propInp = body.querySelector<HTMLInputElement>("#party-soup-proposal");
  propInp?.addEventListener("input", () => {
    draft.proposal = propInp.value;
  });

  const submitProposal = () => {
    const txt = (propInp?.value || "").trim();
    if (!txt) {
      showToast("请输入问题内容");
      return;
    }
    draft.proposal = "";
    void dispatchAction({ action: "soup_propose_q", text: txt });
  };

  body.querySelector("#party-soup-propose-btn")?.addEventListener("click", submitProposal);
  propInp?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      submitProposal();
    }
  });

  body.querySelector("#party-soup-v-yes")?.addEventListener("click", () => {
    void dispatchAction({ action: "soup_vote_q", vote: "yes" });
  });
  body.querySelector("#party-soup-v-no")?.addEventListener("click", () => {
    void dispatchAction({ action: "soup_vote_q", vote: "no" });
  });

  body.querySelectorAll<HTMLButtonElement>("[data-soup-ans]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const ans = btn.dataset.soupAns;
      if (ans) void dispatchAction({ action: "soup_answer_q", ans });
    });
  });

  body.querySelector("#party-soup-add5")?.addEventListener("click", () => {
    void dispatchAction({ action: "soup_add_quota", delta: 5 });
  });

  body.querySelector("#party-soup-end-trigger")?.addEventListener("click", () => {
    if (soup.truth && !draft.endingPromptOpen) {
      void dispatchAction({ action: "soup_end" });
      return;
    }
    draft.endingPromptOpen = !draft.endingPromptOpen;
    rerender();
  });

  const endTruthInp = body.querySelector<HTMLTextAreaElement>("#party-soup-end-truth");
  endTruthInp?.addEventListener("input", () => {
    draft.endTruth = endTruthInp.value;
  });

  body.querySelector("#party-soup-end-confirm")?.addEventListener("click", () => {
    const truthText = (endTruthInp?.value || draft.endTruth || "").trim();
    draft.endingPromptOpen = false;
    draft.endTruth = "";
    void dispatchAction({ action: "soup_end", truth: truthText });
  });

  body.querySelector("#party-soup-end-cancel")?.addEventListener("click", () => {
    draft.endingPromptOpen = false;
    rerender();
  });

  body.querySelector("#party-soup-next-rot")?.addEventListener("click", () => {
    draft.surface = "";
    draft.truth = "";
    draft.endTruth = "";
    draft.endingPromptOpen = false;
    void dispatchAction({ action: "soup_reset", rotateHost: true });
  });
  body.querySelector("#party-soup-next-keep")?.addEventListener("click", () => {
    draft.surface = "";
    draft.truth = "";
    draft.endTruth = "";
    draft.endingPromptOpen = false;
    void dispatchAction({ action: "soup_reset", rotateHost: false });
  });
  body.querySelector("#party-soup-vol-next")?.addEventListener("click", async () => {
    draft.surface = "";
    draft.truth = "";
    draft.endTruth = "";
    draft.endingPromptOpen = false;
    await dispatchAction({ action: "volunteer_host" });
    await dispatchAction({ action: "soup_reset", rotateHost: false });
  });
}
