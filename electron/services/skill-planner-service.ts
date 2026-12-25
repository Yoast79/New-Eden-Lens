import type {
  CharacterAttributesDto,
  ImplantDetailDto,
  SkillMonitorDto,
  SkillPrerequisiteRef,
  SkillRequirementNode
} from '@shared/types/modules-data';
import {
  computeSkillDependencyDepths,
  REQ_SKILL_DOGMA_ATTR_IDS,
  REQ_SKILL_DOGMA_PAIRS,
  sortSkillsByDependency
} from '@shared/utils/skillDependencies';
import type { LocalDatabase } from '../db/connection';
import type { CharacterRepository } from '../db/repositories/characterRepo';
import type { EsiClient } from './esi-client';

const REQ_SKILL_ATTRS = REQ_SKILL_DOGMA_PAIRS;

const ATTR_PRIMARY = 180;
const ATTR_SECONDARY = 181;
const ATTR_RANK = 275;

/**
 * Loads the full category-16 (Skill) prerequisite graph and name map from the local SDE tables.
 */
export function loadAllSkillPrerequisites(db: LocalDatabase): {
  prereqMap: Map<number, SkillPrerequisiteRef[]>;
  skillNameMap: Map<number, string>;
} {
  const attrList = REQ_SKILL_DOGMA_ATTR_IDS.join(',');
  const rows = db.all<{
    type_id: number;
    type_name: string;
    attribute_id: number | null;
    value: number | null;
  }>(
    `SELECT t.type_id, t.type_name, d.attribute_id, d.value
     FROM sde_inv_types t
     JOIN sde_inv_groups g ON g.group_id = t.group_id
     LEFT JOIN sde_type_dogma_attributes d
       ON d.type_id = t.type_id AND d.attribute_id IN (${attrList})
     WHERE g.category_id = 16`
  );

  const skillNameMap = new Map<number, string>();
  const dogmaBySkill = new Map<number, Map<number, number>>();

  for (const r of rows) {
    skillNameMap.set(r.type_id, r.type_name);
    if (r.attribute_id !== null && r.value !== null) {
      let dm = dogmaBySkill.get(r.type_id);
      if (!dm) {
        dm = new Map<number, number>();
        dogmaBySkill.set(r.type_id, dm);
      }
      dm.set(r.attribute_id, r.value);
    }
  }

  const prereqMap = new Map<number, SkillPrerequisiteRef[]>();
  for (const skillId of skillNameMap.keys()) {
    const dm = dogmaBySkill.get(skillId);
    if (!dm) {
      prereqMap.set(skillId, []);
      continue;
    }
    const byReqId = new Map<number, number>();
    for (const [skillAttrId, levelAttrId] of REQ_SKILL_DOGMA_PAIRS) {
      const reqId = dm.get(skillAttrId);
      if (!reqId) continue;
      const reqSkillId = Math.round(reqId);
      const reqLevel = Math.min(5, Math.max(1, Math.round(dm.get(levelAttrId) ?? 1)));
      const prev = byReqId.get(reqSkillId) ?? 0;
      if (reqLevel > prev) byReqId.set(reqSkillId, reqLevel);
    }
    const list: SkillPrerequisiteRef[] = [];
    for (const [reqSkillId, requiredLevel] of byReqId.entries()) {
      list.push({
        skillId: reqSkillId,
        skillName: skillNameMap.get(reqSkillId) ?? `Skill #${reqSkillId}`,
        requiredLevel
      });
    }
    prereqMap.set(skillId, list);
  }

  return { prereqMap, skillNameMap };
}

export function skillPointsForLevel(rank: number, level: number): number {
  if (level <= 0) return 0;
  return Math.ceil(250 * rank * Math.pow(32, (level - 1) / 2));
}

export class SkillPlannerService {
  constructor(
    private readonly db: LocalDatabase,
    private readonly characterRepo: CharacterRepository,
    private readonly esiClient: EsiClient
  ) {}

  resolveImplantDetails(implantIds: number[]): ImplantDetailDto[] {
    const implants: ImplantDetailDto[] = implantIds.map((typeId) => {
      const typeRow = this.db.get<{ type_name: string }>(
        'SELECT type_name FROM sde_inv_types WHERE type_id = ?',
        [typeId]
      );
      const dogma = this.getTypeDogmaMap(typeId);
      return {
        typeId,
        name: typeRow?.type_name ?? `Implant #${typeId}`,
        slot: dogma.has(331) ? Math.round(dogma.get(331)!) : null,
        bonuses: {
          charisma: dogma.get(175) ?? 0,
          intelligence: dogma.get(176) ?? 0,
          memory: dogma.get(177) ?? 0,
          perception: dogma.get(178) ?? 0,
          willpower: dogma.get(179) ?? 0
        }
      };
    });

    implants.sort((a, b) => (a.slot ?? 99) - (b.slot ?? 99));
    return implants;
  }

  async syncCharacterAttributesAndImplants(characterId: number): Promise<{
    attributes: CharacterAttributesDto;
    implants: ImplantDetailDto[];
  }> {
    const [attrsRes, implantIdsRes] = await Promise.all([
      this.esiClient
        .request<CharacterAttributesDto>(`/characters/${characterId}/attributes`, { characterId })
        .catch(() => null),
      this.esiClient
        .request<number[]>(`/characters/${characterId}/implants`, { characterId })
        .catch(() => null)
    ]);

    let attributes: CharacterAttributesDto;
    if (attrsRes && typeof attrsRes.charisma === 'number') {
      attributes = attrsRes;
      this.db.run('UPDATE characters SET attributes_json = ? WHERE character_id = ?', [
        JSON.stringify(attributes),
        characterId
      ]);
    } else {
      const charRow = this.db.get<{ attributes_json: string | null }>(
        'SELECT attributes_json FROM characters WHERE character_id = ?',
        [characterId]
      );
      let parsed: Partial<CharacterAttributesDto> | null = null;
      if (charRow?.attributes_json) {
        try {
          parsed = JSON.parse(charRow.attributes_json) as Partial<CharacterAttributesDto>;
        } catch {
          parsed = null;
        }
      }
      if (
        parsed &&
        typeof parsed.charisma === 'number' &&
        typeof parsed.intelligence === 'number' &&
        typeof parsed.memory === 'number' &&
        typeof parsed.perception === 'number' &&
        typeof parsed.willpower === 'number'
      ) {
        attributes = {
          charisma: parsed.charisma,
          intelligence: parsed.intelligence,
          memory: parsed.memory,
          perception: parsed.perception,
          willpower: parsed.willpower
        };
      } else {
        attributes = {
          charisma: 20,
          intelligence: 20,
          memory: 20,
          perception: 20,
          willpower: 20
        };
      }
    }

    let implantIds: number[];
    if (Array.isArray(implantIdsRes)) {
      implantIds = implantIdsRes;
      const charExists = this.db.get<{ ok: number }>(
        'SELECT 1 AS ok FROM characters WHERE character_id = ?',
        [characterId]
      );
      if (charExists) {
        this.db.run(
          `INSERT INTO character_clones (
             character_id, active_implants_json, jump_clones_json, updated_at
           ) VALUES (?, ?, '[]', ?)
           ON CONFLICT(character_id) DO UPDATE SET
             active_implants_json = excluded.active_implants_json,
             updated_at = excluded.updated_at`,
          [characterId, JSON.stringify(implantIds), Date.now()]
        );
      }
    } else {
      const cloneRow = this.db.get<{ active_implants_json: string | null }>(
        'SELECT active_implants_json FROM character_clones WHERE character_id = ?',
        [characterId]
      );
      try {
        const parsedIds = cloneRow?.active_implants_json
          ? (JSON.parse(cloneRow.active_implants_json) as unknown)
          : [];
        implantIds = Array.isArray(parsedIds)
          ? parsedIds.filter((id): id is number => typeof id === 'number')
          : [];
      } catch {
        implantIds = [];
      }
    }

    const implants = this.resolveImplantDetails(implantIds);
    return { attributes, implants };
  }

  resolveSkillRequirements(
    targets: Array<{ typeId: number; targetLevel?: number }>,
    characterId: number | null
  ): SkillRequirementNode[] {
    const requiredLevels = new Map<number, number>();
    const queue: Array<{ typeId: number; targetLevel?: number }> = [...targets];
    const visitedItemTypes = new Set<string>();

    while (queue.length > 0) {
      const current = queue.shift()!;
      const visitKey = `${current.typeId}:${current.targetLevel ?? 0}`;
      if (visitedItemTypes.has(visitKey)) continue;
      visitedItemTypes.add(visitKey);

      const typeInfo = this.db.get<{ category_id: number | null; type_name: string }>(
        `SELECT g.category_id, t.type_name
         FROM sde_inv_types t
         LEFT JOIN sde_inv_groups g ON g.group_id = t.group_id
         WHERE t.type_id = ?`,
        [current.typeId]
      );

      // Category 16 is Skill
      if (typeInfo?.category_id === 16 && current.targetLevel) {
        const prev = requiredLevels.get(current.typeId) ?? 0;
        if (current.targetLevel > prev) {
          requiredLevels.set(current.typeId, Math.min(5, Math.max(1, current.targetLevel)));
        }
      }

      const attrs = this.getTypeDogmaMap(current.typeId);
      for (const [skillAttrId, levelAttrId] of REQ_SKILL_ATTRS) {
        const reqSkillId = attrs.get(skillAttrId);
        if (!reqSkillId) continue;
        const reqLevel = Math.min(5, Math.max(1, Math.round(attrs.get(levelAttrId) ?? 1)));
        const prev = requiredLevels.get(reqSkillId) ?? 0;
        if (reqLevel > prev) {
          requiredLevels.set(reqSkillId, reqLevel);
        }
        queue.push({ typeId: reqSkillId, targetLevel: reqLevel });
      }
    }

    const trainedMap = new Map<number, { level: number; sp: number }>();
    if (characterId !== null) {
      const charSkills = this.characterRepo.getCharacterSkills(characterId);
      for (const s of charSkills.skills) {
        trainedMap.set(s.skillId, { level: s.trainedSkillLevel, sp: s.skillpointsInSkill });
      }
    }

    const { prereqMap } = loadAllSkillPrerequisites(this.db);
    const nodes: SkillRequirementNode[] = [];
    for (const [skillId, reqLevel] of requiredLevels.entries()) {
      const typeRow = this.db.get<{ type_name: string }>(
        'SELECT type_name FROM sde_inv_types WHERE type_id = ?',
        [skillId]
      );
      const dogma = this.getTypeDogmaMap(skillId);
      const rank = dogma.get(ATTR_RANK) ?? 1;
      const primaryAttributeId = dogma.get(ATTR_PRIMARY) ?? null;
      const secondaryAttributeId = dogma.get(ATTR_SECONDARY) ?? null;

      const trained = trainedMap.get(skillId);
      const trainedLevel = trained?.level ?? 0;
      const currentSp = trained?.sp ?? 0;
      const reqSp = skillPointsForLevel(rank, reqLevel);
      const missingSp = trainedLevel >= reqLevel ? 0 : Math.max(0, reqSp - currentSp);

      nodes.push({
        skillId,
        skillName: typeRow?.type_name ?? `Skill #${skillId}`,
        rank,
        primaryAttributeId,
        secondaryAttributeId,
        requiredLevel: reqLevel,
        trainedLevel,
        currentSp,
        requiredSp: reqSp,
        missingSp,
        prerequisites: prereqMap.get(skillId) ?? []
      });
    }

    return sortSkillsByDependency(nodes, prereqMap);
  }

  private getTypeDogmaMap(typeId: number): Map<number, number> {
    const rows = this.db.all<{ attribute_id: number; value: number }>(
      'SELECT attribute_id, value FROM sde_type_dogma_attributes WHERE type_id = ?',
      [typeId]
    );
    return new Map(rows.map((r) => [r.attribute_id, r.value]));
  }

  async getSkillMonitor(characterId: number): Promise<SkillMonitorDto> {
    interface EsiSkillQueueRow {
      queue_position: number;
      skill_id: number;
      finished_level: number;
      training_start_sp?: number;
      level_start_sp?: number;
      level_end_sp?: number;
      start_date?: string;
      finish_date?: string;
    }
    interface EsiSkillsRes {
      skills: Array<{
        skill_id: number;
        active_skill_level: number;
        trained_skill_level: number;
        skillpoints_in_skill: number;
      }>;
      total_sp: number;
      unallocated_sp?: number;
    }

    const [{ attributes, implants }, rawQueueRes, rawSkills] = await Promise.all([
      this.syncCharacterAttributesAndImplants(characterId),
      this.esiClient
        .request<EsiSkillQueueRow[]>(`/characters/${characterId}/skillqueue`, { characterId })
        .catch(() => null),
      this.esiClient
        .request<EsiSkillsRes>(`/characters/${characterId}/skills`, { characterId })
        .catch(() => null)
    ]);

    let rawQueue: EsiSkillQueueRow[];
    if (Array.isArray(rawQueueRes)) {
      rawQueue = rawQueueRes;
      const charExists = this.db.get<{ ok: number }>(
        'SELECT 1 AS ok FROM characters WHERE character_id = ?',
        [characterId]
      );
      if (charExists) {
        this.db.transaction((raw) => {
          raw.run('DELETE FROM skill_queue WHERE character_id = ?', [characterId]);
          const stmt = raw.prepare(
            `INSERT INTO skill_queue (
               character_id, queue_position, skill_id, finished_level,
               start_date, finish_date, training_start_sp, level_start_sp, level_end_sp
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          );
          try {
            for (const q of rawQueue) {
              stmt.run([
                characterId,
                q.queue_position,
                q.skill_id,
                q.finished_level,
                q.start_date ? Date.parse(q.start_date) || null : null,
                q.finish_date ? Date.parse(q.finish_date) || null : null,
                q.training_start_sp ?? null,
                q.level_start_sp ?? null,
                q.level_end_sp ?? null
              ]);
            }
          } finally {
            stmt.free();
          }
        });
      }
    } else {
      const savedQueue = this.db.all<{
        queue_position: number;
        skill_id: number;
        finished_level: number;
        start_date: number | null;
        finish_date: number | null;
        training_start_sp: number | null;
        level_start_sp: number | null;
        level_end_sp: number | null;
      }>(
        `SELECT queue_position, skill_id, finished_level, start_date, finish_date,
                training_start_sp, level_start_sp, level_end_sp
         FROM skill_queue
         WHERE character_id = ?
         ORDER BY queue_position ASC`,
        [characterId]
      );
      rawQueue = savedQueue.map((q) => ({
        queue_position: q.queue_position,
        skill_id: q.skill_id,
        finished_level: q.finished_level,
        training_start_sp: q.training_start_sp ?? undefined,
        level_start_sp: q.level_start_sp ?? undefined,
        level_end_sp: q.level_end_sp ?? undefined,
        start_date: q.start_date ? new Date(q.start_date).toISOString() : undefined,
        finish_date: q.finish_date ? new Date(q.finish_date).toISOString() : undefined
      }));
    }

    if (rawSkills && Array.isArray(rawSkills.skills)) {
      this.characterRepo.saveSkills(
        characterId,
        rawSkills.total_sp ?? 0,
        rawSkills.unallocated_sp ?? 0,
        rawSkills.skills
      );
    }

    const charSkills = this.characterRepo.getCharacterSkills(characterId);
    const trainedMap = new Map(charSkills.skills.map((s) => [s.skillId, s]));

    const catalogRows = this.db.all<{
      type_id: number;
      type_name: string;
      group_name: string;
      rank: number | null;
      primary_attr_id: number | null;
      secondary_attr_id: number | null;
    }>(
      `SELECT t.type_id, t.type_name, g.group_name,
              (SELECT d.value FROM sde_type_dogma_attributes d WHERE d.type_id = t.type_id AND d.attribute_id = 275 LIMIT 1) AS rank,
              (SELECT d.value FROM sde_type_dogma_attributes d WHERE d.type_id = t.type_id AND d.attribute_id = 180 LIMIT 1) AS primary_attr_id,
              (SELECT d.value FROM sde_type_dogma_attributes d WHERE d.type_id = t.type_id AND d.attribute_id = 181 LIMIT 1) AS secondary_attr_id
       FROM sde_inv_types t
       JOIN sde_inv_groups g ON g.group_id = t.group_id
       WHERE g.category_id = 16 AND t.published = 1
       ORDER BY g.group_name ASC, t.type_name ASC`
    );

    const catalogMap = new Map(catalogRows.map((r) => [r.type_id, r]));
    const trainingMap = new Map<number, number>();
    for (const q of rawQueue) {
      if (!trainingMap.has(q.skill_id)) {
        trainingMap.set(q.skill_id, q.finished_level);
      }
    }

    const queue = [...rawQueue]
      .sort((a, b) => a.queue_position - b.queue_position)
      .map((q) => {
        const meta = catalogMap.get(q.skill_id);
        return {
          queuePosition: q.queue_position,
          skillId: q.skill_id,
          skillName: meta?.type_name ?? `Skill #${q.skill_id}`,
          groupName: meta?.group_name ?? 'Skill',
          finishedLevel: q.finished_level,
          trainingStartSp: q.training_start_sp ?? 0,
          levelStartSp: q.level_start_sp ?? 0,
          levelEndSp: q.level_end_sp ?? 0,
          startDate: q.start_date ?? null,
          finishDate: q.finish_date ?? null
        };
      });

    const { prereqMap } = loadAllSkillPrerequisites(this.db);
    const depths = computeSkillDependencyDepths(prereqMap);

    const skills = catalogRows.map((c) => {
      const tr = trainedMap.get(c.type_id);
      return {
        skillId: c.type_id,
        skillName: c.type_name,
        groupName: c.group_name,
        rank: c.rank ?? 1,
        trainedLevel: tr?.trainedSkillLevel ?? 0,
        activeLevel: tr?.activeSkillLevel ?? 0,
        skillpointsInSkill: tr?.skillpointsInSkill ?? 0,
        isTraining: trainingMap.has(c.type_id),
        trainingToLevel: trainingMap.get(c.type_id) ?? null,
        primaryAttributeId: c.primary_attr_id != null ? Math.round(c.primary_attr_id) : null,
        secondaryAttributeId: c.secondary_attr_id != null ? Math.round(c.secondary_attr_id) : null,
        prerequisites: prereqMap.get(c.type_id) ?? [],
        dependencyDepth: depths.get(c.type_id) ?? 0
      };
    });

    return {
      characterId,
      totalSp: charSkills.totalSp,
      unallocatedSp: charSkills.unallocatedSp,
      attributes,
      implants,
      queue,
      skills
    };
  }
}

