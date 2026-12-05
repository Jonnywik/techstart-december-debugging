import { useId } from 'react';
import type { LeaderboardEntry } from '../shared/event';
import { ROUNDS } from '../shared/rounds';
import { sortLeaderboard, type LeaderboardSort, type PracticeResult, type PublicResult } from './host-ui';

export const leaderboardPoints = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export type { PracticeResult, PublicResult } from './host-ui';

export function LeaderboardResults({ teams, sort }: { teams: PublicResult[]; sort?: LeaderboardSort }) {
  const headingId = useId();
  const ordered = sort ? sortLeaderboard(teams, sort) : teams;
  const ranked = ordered.filter(team => 'rank' in team);
  const tiers = [...new Set(ranked.map(team => team.tier))].sort((a, b) => a - b);
  const practice = ordered.filter(team => 'result' in team);
  if (teams.length === 0) return <p className="card">No teams in these standings yet.</p>;

  return <>
    {tiers.length > 0 && <div className="projection-grid">
      {tiers.map(tier => <section className="card projection-tier" key={tier} aria-labelledby={`${headingId}-${tier}`}>
        <h3 id={`${headingId}-${tier}`}>Tier {tier}</h3>
        <LeaderboardTable teams={ranked.filter(team => team.tier === tier)} label={`Tier ${tier} standings`} showProgress />
      </section>)}
    </div>}
    {practice.length > 0 && <section className="card results-panel" aria-label="Practice team results">
      <table className="results leaderboard-table">
        <thead><tr><th scope="col">Team</th><th scope="col">Tier</th><th scope="col">Submission</th></tr></thead>
        <tbody>{practice.map((team, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: Projected practice labels can repeat.
          <tr key={`${team.tier}-${team.label}-${index}`}>
            <th scope="row">{team.label}</th><td>{team.tier}</td>
            <td>{team.result ? <>{team.result.status}{team.result.score !== undefined && ` · ${leaderboardPoints.format(team.result.score)} points`}</> : 'No submission recorded'}</td>
          </tr>
        ))}</tbody>
      </table>
    </section>}
  </>;
}

export function LeaderboardTable({ teams, label, showProgress = false }: {
  teams: LeaderboardEntry[];
  label: string;
  showProgress?: boolean;
}) {
  return <table className="results leaderboard-table" aria-label={label}>
    <thead><tr>
      <th scope="col">Rank</th><th scope="col">Team</th><th scope="col" className="leaderboard-points">Points</th>
      {showProgress && <th scope="col" className="leaderboard-rounds">Rounds</th>}
    </tr></thead>
    <tbody>{teams.map((team, index) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: Standings omit IDs and team labels can repeat.
      <tr key={`${team.label}-${index}`} data-leading={team.rank === 1}>
        <td><span className="leaderboard-rank">{team.rank}</span></td>
        <th scope="row">{team.label}</th>
        <td className="leaderboard-points">{leaderboardPoints.format(team.score)}</td>
        {showProgress && <td className="leaderboard-rounds">{team.completed}/{ROUNDS.length}</td>}
      </tr>
    ))}</tbody>
  </table>;
}
