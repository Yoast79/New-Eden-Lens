import type { FleetCompositionDto, FleetMemberDto } from '@shared/types/modules-data';
import type { LocalDatabase } from '../db/connection';

export class FleetService {
  constructor(private readonly db: LocalDatabase) {}

  listFleets(): FleetCompositionDto[] {
    const fleets = this.db.all<{
      id: number;
      name: string;
      description: string;
      created_at: number;
    }>('SELECT * FROM fleet_compositions ORDER BY created_at DESC');

    return fleets.map((f) => {
      const members = this.db.all<{
        id: number;
        fleet_id: number;
        fitting_id: number | null;
        ship_type_id: number;
        ship_name: string | null;
        fit_name: string;
        role_label: string;
        quantity: number;
        notes: string;
      }>(
        `SELECT m.*, t.type_name AS ship_name
         FROM fleet_members m
         LEFT JOIN sde_inv_types t ON t.type_id = m.ship_type_id
         WHERE m.fleet_id = ?
         ORDER BY m.id ASC`,
        [f.id]
      );

      const mappedMembers: FleetMemberDto[] = members.map((m) => ({
        id: m.id,
        fleetId: m.fleet_id,
        fittingId: m.fitting_id,
        shipTypeId: m.ship_type_id,
        shipName: m.ship_name ?? `Ship #${m.ship_type_id}`,
        fitName: m.fit_name,
        roleLabel: m.role_label,
        quantity: m.quantity,
        notes: m.notes
      }));

      return {
        id: f.id,
        name: f.name,
        description: f.description,
        createdAt: f.created_at,
        members: mappedMembers
      };
    });
  }

  createFleet(name: string, description: string): FleetCompositionDto[] {
    this.db.run('INSERT INTO fleet_compositions (name, description, created_at) VALUES (?, ?, ?)', [
      name.trim() || 'New Fleet Doctrine',
      description.trim(),
      Date.now()
    ]);
    return this.listFleets();
  }

  deleteFleet(id: number): FleetCompositionDto[] {
    this.db.run('DELETE FROM fleet_compositions WHERE id = ?', [id]);
    return this.listFleets();
  }

  updateFleet(id: number, name: string, description: string): FleetCompositionDto[] {
    this.db.run('UPDATE fleet_compositions SET name = ?, description = ? WHERE id = ?', [
      name.trim() || 'New Fleet Doctrine',
      description.trim(),
      id
    ]);
    return this.listFleets();
  }

  duplicateFleet(id: number): FleetCompositionDto[] {
    const orig = this.db.get<{ id: number; name: string; description: string }>(
      'SELECT id, name, description FROM fleet_compositions WHERE id = ?',
      [id]
    );
    if (!orig) return this.listFleets();
    this.db.run('INSERT INTO fleet_compositions (name, description, created_at) VALUES (?, ?, ?)', [
      `${orig.name} (copy)`,
      orig.description,
      Date.now()
    ]);
    const inserted = this.db.get<{ id: number }>('SELECT last_insert_rowid() AS id');
    const newId = inserted?.id;
    if (!newId) return this.listFleets();
    const members = this.db.all<{
      fitting_id: number | null;
      ship_type_id: number;
      fit_name: string;
      role_label: string;
      quantity: number;
      notes: string;
    }>('SELECT fitting_id, ship_type_id, fit_name, role_label, quantity, notes FROM fleet_members WHERE fleet_id = ?', [
      id
    ]);
    for (const m of members) {
      this.db.run(
        `INSERT INTO fleet_members (fleet_id, fitting_id, ship_type_id, fit_name, role_label, quantity, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [newId, m.fitting_id, m.ship_type_id, m.fit_name, m.role_label, m.quantity, m.notes]
      );
    }
    return this.listFleets();
  }

  addMember(input: {
    fleetId: number;
    fittingId?: number | null;
    shipTypeId: number;
    fitName: string;
    roleLabel: string;
    quantity: number;
    notes?: string;
  }): FleetCompositionDto[] {
    this.db.run(
      `INSERT INTO fleet_members (fleet_id, fitting_id, ship_type_id, fit_name, role_label, quantity, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        input.fleetId,
        input.fittingId ?? null,
        input.shipTypeId,
        input.fitName.trim(),
        input.roleLabel,
        Math.max(1, input.quantity),
        input.notes ?? ''
      ]
    );
    return this.listFleets();
  }

  removeMember(memberId: number): FleetCompositionDto[] {
    this.db.run('DELETE FROM fleet_members WHERE id = ?', [memberId]);
    return this.listFleets();
  }

  updateMember(
    memberId: number,
    input: { roleLabel: string; quantity: number; notes: string; fitName?: string }
  ): FleetCompositionDto[] {
    this.db.run(
      `UPDATE fleet_members
       SET role_label = ?, quantity = ?, notes = ?, fit_name = COALESCE(?, fit_name)
       WHERE id = ?`,
      [input.roleLabel, Math.max(1, input.quantity), input.notes ?? '', input.fitName?.trim() ?? null, memberId]
    );
    return this.listFleets();
  }
}

