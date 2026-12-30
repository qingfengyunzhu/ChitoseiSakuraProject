import {
  escapeHtml,
  PARTY_ICONS,
  TL_INSPIRATIONS,
  type PartyRoomSnapshot,
} from "../types";

export interface TlGameDraftState {
  opts: [string, string, string];
  secretIdx: number;
  inspIdx: number;
}

export interface TlGameRenderContext {
  body: HTMLElement;
  state: PartyRoomSnapshot;
  myQq: string;
  isAdmin: boolean;
  draft: TlGameDraftState;
  dispatchAction: (payload: Record<string, unknown>) => Promise<void>;
  rerender: () => void;
}

export function renderTwoTruthsGame(ctx: TlGameRenderContext): void {
  const { body, state: st, myQq, isAdmin, draft, dispatchAction, rerender } = ctx;
  const tl = st.tl;
  const is2T1L = tl.variant === "2t1l";
  const targetWord = is2T1L ? "假的" : "真的";
  const presOnline = st.players.find((p) => p.qq === tl.presenterQq);
  const presName = presOnline?.nickname || tl.presenterNickname || "待定";
  const amPresenter = tl.presenterQq === myQq;
  const isHost = st.hostQq === myQq;
  const canManage = amPresenter || isHost || isAdmin;
  const labels = ["①", "②", "③"];

  const headerHtml = `
    <div class="party-section-head">
      <h3 class="party-section-title">${PARTY_ICONS.mask}<span>${is2T1L ? "两真一假" : "两假一真"}</span></h3>
      ${
        canManage || !st.hostQq
          ? `
        <div class="party-seg" role="group" aria-label="玩法模式">
          <button type="button" class="party-seg-btn ${is2T1L ? "active" : ""}" data-tl-var="2t1l">两真一假</button>
          <button type="button" class="party-seg-btn ${!is2T1L ? "active" : ""}" data-tl-var="2l1t">两假一真</button>
        </div>
      `
          : `<span class="party-mini-chip">选出${targetWord}</span>`
      }
    </div>
    <div class="party-section-head party-muted">
      <span>出题方：<strong>${escapeHtml(presName)}</strong></span>
      <span>答对 +1（≥3 连对 +2）· 出题 5/3/1/0</span>
    </div>
  `;

  let stageHtml = "";
  if (tl.stage === "setup") {
    if (amPresenter) {
      const insp = TL_INSPIRATIONS[draft.inspIdx % TL_INSPIRATIONS.length];
      stageHtml = `
        <div class="party-sub-card">
          <div class="party-section-head">
            <strong class="party-card-label">填写 3 个选项</strong>
            <button type="button" class="nga-ghost-btn party-btn-compact" id="party-tl-insp">换灵感</button>
          </div>
          <div class="party-muted">${escapeHtml(insp)}</div>

          <div class="party-opt-row">
            <span class="party-opt-num">①</span>
            <input id="party-tl-opt-0" type="text" maxlength="200" class="party-input" value="${escapeHtml(draft.opts[0])}" placeholder="第 1 句（支持一次粘贴三行自动拆分）" />
          </div>
          <div class="party-opt-row">
            <span class="party-opt-num">②</span>
            <input id="party-tl-opt-1" type="text" maxlength="200" class="party-input" value="${escapeHtml(draft.opts[1])}" placeholder="第 2 句" />
          </div>
          <div class="party-opt-row">
            <span class="party-opt-num">③</span>
            <input id="party-tl-opt-2" type="text" maxlength="200" class="party-input" value="${escapeHtml(draft.opts[2])}" placeholder="第 3 句" />
          </div>

          <div class="party-secret-row">
            <strong class="party-card-label">底牌（${targetWord}）：</strong>
            ${[0, 1, 2]
              .map(
                (i) => `
                <button type="button" class="${draft.secretIdx === i ? "nga-primary-btn" : "nga-ghost-btn"} party-btn-compact" data-tl-sec="${i}">${labels[i]} 是${targetWord}</button>
              `,
              )
              .join("")}
          </div>

          <div class="party-inline-actions">
            <button type="button" class="nga-primary-btn" id="party-tl-publish">发布题目</button>
          </div>
        </div>
      `;
    } else {
      stageHtml = `
        <div class="party-dice-result">
          <strong>${tl.presenterQq ? `等待 ${escapeHtml(presName)} 出题…` : "房主空缺，点击顶栏「我当房主」出题"}</strong>
        </div>
      `;
    }
  } else if (tl.stage === "voting") {
    const voters = st.players.filter((p) => p.qq !== tl.presenterQq);
    const votedSet = new Set(tl.votedQqs);
    const mePlayer = st.players.find((p) => p.qq === myQq);
    const streakNote =
      !amPresenter && mePlayer && mePlayer.tlStreak > 0
        ? ` · ${mePlayer.tlStreak} 连对${mePlayer.tlStreak >= 2 ? "（再对 +2）" : ""}`
        : "";

    stageHtml = `
      <div class="party-sub-card">
        <div class="party-section-head">
          <strong class="party-card-label">
            ${
              amPresenter
                ? "等待大家暗票投票（连对已冻结）"
                : `选出【${targetWord}】的一项${streakNote}`
            }
          </strong>
          <span class="party-mini-chip done">已投 ${voters.filter((v) => votedSet.has(v.qq)).length} / ${voters.length}</span>
        </div>

        <div class="party-stack-sm">
          ${tl.options
            .map((opt, idx) => {
              const picked = !amPresenter && tl.myVote === idx;
              return `
                <button type="button" class="party-vote-card ${picked ? "selected" : ""}" data-tl-vote="${idx}" ${amPresenter ? "disabled" : ""}>
                  <span class="party-vote-text">
                    <span class="party-opt-num">${labels[idx]}</span>
                    <span>${escapeHtml(opt)}</span>
                  </span>
                  <span class="party-mini-chip ${picked ? "done" : ""}">${amPresenter ? "候选项" : picked ? "已选" : "投票"}</span>
                </button>
              `;
            })
            .join("")}
        </div>

        <div class="party-chip-list">
          ${voters
            .map(
              (v) =>
                `<span class="party-mini-chip ${votedSet.has(v.qq) ? "done" : ""}">${escapeHtml(v.nickname)} ${votedSet.has(v.qq) ? "✓" : "…"}</span>`,
            )
            .join("")}
        </div>

        ${
          canManage
            ? `<div class="party-inline-actions"><button type="button" class="nga-primary-btn" id="party-tl-reveal">锁票揭晓</button></div>`
            : ""
        }
      </div>
    `;
  } else {
    const revVotes = tl.revealedVotes || {};
    const votedPlayers = Object.keys(revVotes)
      .filter((qq) => qq !== tl.presenterQq)
      .map((qq) => {
        const found = st.players.find((p) => p.qq === qq);
        return { qq, nickname: found ? found.nickname : qq };
      });

    stageHtml = `
      <div class="party-sub-card">
        <strong class="party-reveal-title">揭晓：选项 ${labels[tl.revealedIdx]} 是${targetWord}</strong>

        <div class="party-stack-sm">
          ${tl.options
            .map((opt, idx) => {
              const isAns = idx === tl.revealedIdx;
              const pickedList = votedPlayers.filter((v) => revVotes[v.qq] === idx);
              return `
                <div class="party-vote-card party-vote-card-result ${isAns ? "revealed-hit" : ""}">
                  <div class="party-section-head">
                    <span class="party-vote-text">
                      <span class="party-opt-num">${labels[idx]}</span>
                      <strong>${escapeHtml(opt)}</strong>
                    </span>
                    <span class="party-mini-chip ${isAns ? "done" : ""}">${isAns ? targetWord : "非目标"} · ${pickedList.length} 票</span>
                  </div>
                  <div class="party-chip-list">
                    ${
                      pickedList.length > 0
                        ? pickedList
                            .map((v) => `<span class="party-mini-chip">${escapeHtml(v.nickname)}</span>`)
                            .join("")
                        : `<span class="party-muted">无人投票</span>`
                    }
                  </div>
                </div>
              `;
            })
            .join("")}
        </div>

        <div class="party-settle-box">
          ${tl.settlementLines
            .map((l) => `<div class="party-settle-line">${escapeHtml(l)}</div>`)
            .join("")}
        </div>

        <div class="party-inline-actions">
          ${
            canManage
              ? `
              <button type="button" class="nga-primary-btn" id="party-tl-next-rot">${st.hostMode === "rotate" ? "下一轮（轮换房主）" : "下一轮（让出房主）"}</button>
              <button type="button" class="nga-ghost-btn" id="party-tl-next-keep">继续出题</button>
            `
              : st.hostMode === "volunteer"
                ? `<button type="button" class="nga-primary-btn" id="party-tl-vol-next">我来出下一题</button>`
                : `<span class="party-muted">等待房主开启下一轮</span>`
          }
        </div>
      </div>
    `;
  }

  body.innerHTML = headerHtml + stageHtml;

  body.querySelectorAll<HTMLButtonElement>("[data-tl-var]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const v = btn.dataset.tlVar;
      if (v && v !== tl.variant) {
        void dispatchAction({ action: "tl_set_variant", variant: v });
      }
    });
  });

  body.querySelector("#party-tl-insp")?.addEventListener("click", () => {
    draft.inspIdx += 1;
    rerender();
  });

  const opt0 = body.querySelector<HTMLInputElement>("#party-tl-opt-0");
  const opt1 = body.querySelector<HTMLInputElement>("#party-tl-opt-1");
  const opt2 = body.querySelector<HTMLInputElement>("#party-tl-opt-2");

  opt0?.addEventListener("input", () => {
    draft.opts[0] = opt0.value;
  });
  opt1?.addEventListener("input", () => {
    draft.opts[1] = opt1.value;
  });
  opt2?.addEventListener("input", () => {
    draft.opts[2] = opt2.value;
  });

  opt0?.addEventListener("paste", (e) => {
    const raw = e.clipboardData?.getData("text") || "";
    const lines = raw
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (lines.length >= 3) {
      e.preventDefault();
      const cleaned = lines
        .slice(0, 3)
        .map((l) => l.replace(/^([①②③123ABCabc][.、\s:：）)]+)/, "").trim()) as [
        string,
        string,
        string,
      ];
      draft.opts = cleaned;
      if (opt0) opt0.value = cleaned[0];
      if (opt1) opt1.value = cleaned[1];
      if (opt2) opt2.value = cleaned[2];
    }
  });

  body.querySelectorAll<HTMLButtonElement>("[data-tl-sec]").forEach((btn) => {
    btn.addEventListener("click", () => {
      draft.secretIdx = Number(btn.dataset.tlSec) || 0;
      rerender();
    });
  });

  body.querySelector("#party-tl-publish")?.addEventListener("click", () => {
    void dispatchAction({
      action: "tl_publish",
      variant: tl.variant,
      options: draft.opts,
      secretIdx: draft.secretIdx,
    });
  });

  body.querySelectorAll<HTMLButtonElement>("[data-tl-vote]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (amPresenter) return;
      const idx = Number(btn.dataset.tlVote);
      void dispatchAction({ action: "tl_vote", choiceIdx: idx });
    });
  });

  body.querySelector("#party-tl-reveal")?.addEventListener("click", () => {
    void dispatchAction({ action: "tl_reveal" });
  });

  body.querySelector("#party-tl-next-rot")?.addEventListener("click", () => {
    draft.opts = ["", "", ""];
    void dispatchAction({ action: "tl_next", rotateHost: true });
  });
  body.querySelector("#party-tl-next-keep")?.addEventListener("click", () => {
    draft.opts = ["", "", ""];
    void dispatchAction({ action: "tl_next", rotateHost: false });
  });
  body.querySelector("#party-tl-vol-next")?.addEventListener("click", async () => {
    draft.opts = ["", "", ""];
    await dispatchAction({ action: "volunteer_host" });
    await dispatchAction({ action: "tl_next", rotateHost: false });
  });
}
