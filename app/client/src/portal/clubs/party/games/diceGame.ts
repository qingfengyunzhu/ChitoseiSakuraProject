import {
  DICE_FACES,
  escapeHtml,
  PARTY_ICONS,
  type PartyRoomSnapshot,
} from "../types";

export interface DiceGameRenderContext {
  body: HTMLElement;
  state: PartyRoomSnapshot;
  myQq: string;
  isAdmin: boolean;
  diceAnimating: boolean;
  visibleDiceRounds: number;
  dispatchAction: (payload: Record<string, unknown>) => Promise<void>;
}

export function renderDiceGame(ctx: DiceGameRenderContext): void {
  const { body, state: st, myQq, isAdmin, diceAnimating, visibleDiceRounds, dispatchAction } = ctx;
  const isHost = st.hostQq === myQq;
  const isHostOrAdmin = isHost || isAdmin;
  const hostPlayer = st.players.find((p) => p.qq === st.hostQq);

  let outcomeHtml = `<div class="party-muted">至少 2 人在线，由房主发起掷骰</div>`;
  if (diceAnimating) {
    outcomeHtml = `
      <div class="party-dice-rolling">${PARTY_ICONS.dice}</div>
      <strong>${visibleDiceRounds > 0 ? "平局自动加赛中…" : "正在掷骰…"}</strong>
    `;
  } else if (st.dice.runId && visibleDiceRounds >= st.dice.rounds.length) {
    outcomeHtml = `
      <div class="party-dice-vs">
        <span class="party-dice-winner">最大（出题）：${escapeHtml(st.dice.winnerNickname)}</span>
        <span class="party-muted">→</span>
        <span class="party-dice-loser">最小（答题）：${escapeHtml(st.dice.loserNickname)}</span>
      </div>
    `;
  }

  const shownRounds = st.dice.rounds.slice(0, visibleDiceRounds);
  const roundsHtml = shownRounds
    .map(
      (rd) => `
      <div class="party-sub-card">
        <div class="party-section-head">
          <strong class="party-card-label">${escapeHtml(rd.title)}</strong>
          <span class="party-muted">${escapeHtml(rd.note)}</span>
        </div>
        <div class="party-dice-rolls-grid">
          ${rd.rolls
            .map(
              (r) => `
              <div class="party-die-chip">
                <span class="party-truncate">${escapeHtml(r.nickname)}</span>
                <span class="party-die-val">${DICE_FACES[r.val] || ""} ${r.val}</span>
              </div>
            `,
            )
            .join("")}
        </div>
      </div>
    `,
    )
    .join("");

  const byMax = [...st.players].sort((a, b) => b.diceMaxCount - a.diceMaxCount);
  const byMin = [...st.players].sort((a, b) => b.diceMinCount - a.diceMinCount);

  body.innerHTML = `
    <div class="party-section-head">
      <h3 class="party-section-title">${PARTY_ICONS.dice}<span>真心话大冒险</span></h3>
      <div class="party-inline-actions">
        ${
          isHost
            ? `<button type="button" class="nga-primary-btn" id="party-btn-roll" ${diceAnimating ? "disabled" : ""}>${diceAnimating ? "掷骰中…" : "开始掷骰"}</button>`
            : `<span class="party-muted">${hostPlayer ? `等待房主 ${escapeHtml(hostPlayer.nickname)}` : "请先自荐房主"}</span>`
        }
        ${
          isHost && st.hostMode === "rotate" && st.dice.runId && !diceAnimating && st.players.length >= 2
            ? `<button type="button" class="nga-ghost-btn" id="party-dice-next-host">轮换房主</button>`
            : ""
        }
      </div>
    </div>

    <div class="party-dice-result">${outcomeHtml}</div>

    ${roundsHtml}

    <div class="party-sub-card">
      <div class="party-section-head">
        <strong class="party-card-label">次数排行</strong>
        ${
          isHostOrAdmin
            ? `<button type="button" class="nga-ghost-btn party-btn-compact" id="party-reset-dice">重置</button>`
            : ""
        }
      </div>
      <div class="party-lb-two">
        <div class="party-lb-col">
          <span class="party-muted party-lb-col-title">最大榜（出题）</span>
          ${byMax
            .map(
              (p, i) => `
              <div class="party-lb-row">
                <span class="party-truncate">${i + 1}. ${escapeHtml(p.nickname)}</span>
                <strong>${p.diceMaxCount} 次</strong>
              </div>
            `,
            )
            .join("")}
        </div>
        <div class="party-lb-col">
          <span class="party-muted party-lb-col-title">最小榜（答题）</span>
          ${byMin
            .map(
              (p, i) => `
              <div class="party-lb-row">
                <span class="party-truncate">${i + 1}. ${escapeHtml(p.nickname)}</span>
                <strong>${p.diceMinCount} 次</strong>
              </div>
            `,
            )
            .join("")}
        </div>
      </div>
    </div>
  `;

  body.querySelector("#party-btn-roll")?.addEventListener("click", () => {
    void dispatchAction({ action: "dice_roll" });
  });
  body.querySelector("#party-dice-next-host")?.addEventListener("click", () => {
    void dispatchAction({ action: "rotate_host" });
  });
  body.querySelector("#party-reset-dice")?.addEventListener("click", () => {
    void dispatchAction({ action: "dice_reset_stats" });
  });
}
