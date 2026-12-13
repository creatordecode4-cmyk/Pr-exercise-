// Your overall rank: emblem, name and the XP left to the next division. Same maths as Home and Progress (rank.ts).
import Link from 'next/link';
import { rankFromXp, type Rank } from '@pr/core';
import { EmblemTile } from './RankEmblem';

export function RankSummary({ rank, href = '/progress/' }: { rank: Rank; href?: string }) {
  const next = rank.next != null ? rankFromXp(rank.next) : null;
  return (
    <Link href={href} className="rank-summary">
      <EmblemTile tier={rank.tier} size={72} />
      <span className="stack" style={{ gap: 2, minWidth: 0 }}>
        <span className="label">Your rank</span>
        <strong className="rank-name">{rank.label}</strong>
        <span className="muted small">{rank.xp.toLocaleString()} XP · {next ? `${(next.xp - rank.xp).toLocaleString()} to ${next.label}` : 'Top rank'}</span>
      </span>
    </Link>
  );
}
