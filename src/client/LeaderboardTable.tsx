import type { LeaderboardEntry } from '../shared/event';

export const leaderboardPoints = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 6 });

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
        {showProgress && <td className="leaderboard-rounds">{team.completed}/4</td>}
      </tr>
    ))}</tbody>
  </table>;
}
