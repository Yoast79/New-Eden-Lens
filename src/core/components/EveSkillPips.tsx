import React from 'react';
import { computeSkillLevelProgress } from '@shared/utils/skillDependencies';

interface EveSkillPipsProps {
  trainedLevel: number;
  skillpointsInSkill?: number;
  rank?: number;
  trainingToLevel?: number | null;
  isTraining?: boolean;
  title?: string;
}

/**
 * EVE Photon UI style 5-square skill level indicator (solid = trained, partial = in progress, blue = queued, empty = untrained).
 */
export const EveSkillPips: React.FC<EveSkillPipsProps> = ({
  trainedLevel,
  skillpointsInSkill = 0,
  rank = 1,
  trainingToLevel = null,
  isTraining = false,
  title
}) => {
  const prog = computeSkillLevelProgress(trainedLevel, skillpointsInSkill, rank);
  const autoTitle = [
    `Level ${prog.level}/5`,
    skillpointsInSkill > 0 || prog.spMax > 0
      ? `${skillpointsInSkill.toLocaleString()} / ${prog.spMax.toLocaleString()} SP`
      : null,
    prog.level < 5 && prog.partialPctInNextLevel > 0
      ? `${prog.partialPctInNextLevel}% to Lvl ${prog.level + 1}`
      : null,
    trainingToLevel !== null && trainingToLevel > prog.level
      ? `Queued to Lvl ${trainingToLevel}`
      : null
  ]
    .filter(Boolean)
    .join(' · ');

  const tooltip = title ?? autoTitle;

  return (
    <div
      className="inline-flex shrink-0 items-center gap-0.5"
      role="img"
      aria-label={tooltip}
      title={tooltip}
    >
      {[1, 2, 3, 4, 5].map((n) => {
        const trained = n <= prog.level;
        const isPartial = n === prog.level + 1 && prog.partialPctInNextLevel > 0;
        const queued = !trained && trainingToLevel !== null && n <= trainingToLevel;

        if (trained) {
          return <span key={n} className="h-2.5 w-2.5 border border-eve-accent bg-eve-accent" />;
        }

        if (isPartial) {
          return (
            <span
              key={n}
              className={`relative h-2.5 w-2.5 overflow-hidden border bg-eve-bg ${
                queued || isTraining ? 'border-sky-400' : 'border-eve-accent/70'
              }`}
            >
              <span
                className={`absolute inset-y-0 left-0 ${
                  queued || isTraining ? 'bg-sky-400/80' : 'bg-eve-accent/80'
                }`}
                style={{ width: `${prog.partialPctInNextLevel}%` }}
              />
            </span>
          );
        }

        if (queued) {
          return (
            <span
              key={n}
              className={`h-2.5 w-2.5 border border-sky-400 bg-sky-500/35 ${
                isTraining && n === prog.level + 1 ? 'animate-pulse' : ''
              }`}
            />
          );
        }

        return <span key={n} className="h-2.5 w-2.5 border border-eve-border bg-eve-bg" />;
      })}
    </div>
  );
};
