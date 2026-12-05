import { useEffect, useState } from 'react';
import type { LeaderboardEntry } from '../shared/event';
import { lobbyAvatarImage } from './WorkshopScreens';

const refreshMs = 4 * 60 * 1000;
const time = new Intl.DateTimeFormat('en-PH', { timeStyle: 'short' });
const leaderboardPoints = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 0 });

export function ParticipantLeaderboard({ tier, load }: {
  tier: number;
  load: () => Promise<{ teams: LeaderboardEntry[] }>;
}) {
  const [started, setStarted] = useState(false);
  const [standing, setStanding] = useState<{ teams: LeaderboardEntry[]; updated: Date } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!started) return;
    let active = true;
    let timer: number | undefined;
    async function refresh() {
      try {
        const { teams } = await load();
        if (!active) return;
        setStanding({ teams, updated: new Date() });
        setFailed(false);
      } catch {
        if (active) setFailed(true);
      }
      if (active) timer = window.setTimeout(refresh, refreshMs);
    }
    void refresh();
    return () => { active = false; window.clearTimeout(timer); };
  }, [load, started]);

  return <details className="card participant-leaderboard" onToggle={event => {
    if (event.currentTarget.open) setStarted(true);
  }}>
    <summary>Tier {tier} leaderboard</summary>
    {failed && <p role="status">Standings couldn’t refresh. Retrying in 4 minutes.</p>}
    {started && !standing && !failed && <p role="status">Loading standings…</p>}
    {standing && (standing.teams.length ? <section className="participant-standing" aria-label={`Tier ${tier} standings`}>
      <ol className="leaderboard-podium" aria-label="Top three teams">
        {standing.teams.slice(0, 3).map((team, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: Standings omit IDs and team labels can repeat.
          <li key={`${team.label}-${index}`} className="podium-team" data-rank={team.rank}>
            <div className="podium-avatar"><img src={lobbyAvatarImage(team.driverAvatar)} width="96" height="96" alt="" /></div>
            <strong>{team.label}</strong>
            <span className="podium-points">{leaderboardPoints.format(team.score)} pts</span>
            <div className="podium-step"><span className="workspace-sr-only">Rank </span>{team.rank}</div>
          </li>
        ))}
      </ol>
      {standing.teams.length > 3 && <ol className="leaderboard-next" aria-label="Next four teams">
        {standing.teams.slice(3, 7).map((team, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: Standings omit IDs and team labels can repeat.
          <li key={`${team.label}-${index}`}>
            <span className="leaderboard-rank"><span className="workspace-sr-only">Rank </span>{team.rank}</span>
            <strong>{team.label}</strong>
            <span className="leaderboard-points">{leaderboardPoints.format(team.score)} pts</span>
          </li>
        ))}
      </ol>}
      {standing.teams.length > 7 && <p className="leaderboard-count">Showing 7 of {standing.teams.length} teams</p>}
    </section> : <p>No standings yet.</p>)}
    {standing && <p className="leaderboard-updated">Updated {time.format(standing.updated)} · Refreshes every 4 minutes</p>}
  </details>;
}
