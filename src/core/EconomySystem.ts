import {
  COMPANIONS,
  ENEMIES,
  GATE_INTERACT_DISTANCE,
  LEADER_BASE_CARGO_CAPACITY,
  LEADER_BASE_HP,
  LEADER_BASE_HP_REGEN,
  LEADER_HP_REGEN_STEP,
  LEADER_BASE_PICKUP_RADIUS,
  LEADER_BASE_SPEED,
  LEADER_CAMP_HEAL_PER_SEC,
  LEADER_DEFAULT_LEFT_WEAPON,
  LEADER_DEFAULT_RIGHT_WEAPON,
  LEADER_MAX_COMPANION_SLOTS,
  LEADER_UNIT_ID,
  LEADER_ZONE3_COMPANION_SLOTS,
  LOOT_SCATTER_RADIUS_MAX,
  LOOT_SCATTER_RADIUS_MIN,
  MAX_LEADER_BONUS_HP,
  MAX_LEADER_BONUS_REGEN,
  MAX_LEADER_BONUS_SPEED,
  MAX_LOOT_STACKS_PER_RESOURCE,
  SQUAD_MEMBERS,
  SQUAD_MEMBER_MAX_COMPANION_SLOTS,
  UPGRADES,
  WEAPONS,
} from './BalanceConfig';
import { createCompanionState } from './CompanionAI';
import type { EventBus } from './EventBus';
import { createSquadMemberState, getSquadMaxHpMultiplier } from './SquadSystem';
import type { SpatialGrid } from './SpatialGrid';
import { getZoneIdAt } from './WorldMap';
import type {
  CompanionId,
  CompanionState,
  CoreEventMap,
  EnemyState,
  GameState,
  HandSlot,
  HumanUnitState,
  LeaderStatBonuses,
  LootDrop,
  MovementResolution,
  ResourceType,
  SquadMemberId,
  UnitLoadout,
  UpgradeId,
  UpgradeLevels,
  WeaponId,
  ZoneId,
} from './types';

export { getZoneIdAt };

const RESOURCE_TYPES: readonly ResourceType[] = ['leather', 'iron', 'gold'];
const WORLD_LOOT_MARGIN = 16;

// Module-level reusable buffers to avoid allocations in the hot update loop.
const lootQueryBuffer: LootDrop[] = [];
const lootResolveScratch: MovementResolution = { x: 0, y: 0, collided: false };

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function spawnLootForEnemy(
  state: GameState,
  enemy: EnemyState,
  eventBus: EventBus<CoreEventMap>,
  nextRandom: () => number,
  nextLootId: () => string
): void {
  const drops = ENEMIES[enemy.typeId].drops;
  const minX = state.worldMinX + WORLD_LOOT_MARGIN;
  const maxX = state.worldMaxX - WORLD_LOOT_MARGIN;
  const minY = state.worldMinY + WORLD_LOOT_MARGIN;
  const maxY = state.worldMaxY - WORLD_LOOT_MARGIN;

  for (let r = 0; r < RESOURCE_TYPES.length; r++) {
    const resourceType = RESOURCE_TYPES[r];
    const count = drops[resourceType];
    if (count <= 0) {
      continue;
    }

    const stacks =
      count <= MAX_LOOT_STACKS_PER_RESOURCE ? count : MAX_LOOT_STACKS_PER_RESOURCE;
    const baseAmount = Math.floor(count / stacks);
    const remainder = count % stacks;

    for (let i = 0; i < stacks; i++) {
      const amount = baseAmount + (i < remainder ? 1 : 0);
      const angle = nextRandom() * Math.PI * 2;
      const dist =
        LOOT_SCATTER_RADIUS_MIN +
        nextRandom() * (LOOT_SCATTER_RADIUS_MAX - LOOT_SCATTER_RADIUS_MIN);

      const rawX = clamp(enemy.x + Math.cos(angle) * dist, minX, maxX);
      const rawY = clamp(enemy.y + Math.sin(angle) * dist, minY, maxY);
      state.worldMap.resolveMovement(
        rawX,
        rawY,
        8,
        false,
        state.gates,
        lootResolveScratch
      );
      const x = clamp(lootResolveScratch.x, minX, maxX);
      const y = clamp(lootResolveScratch.y, minY, maxY);

      const id = nextLootId();
      state.lootDrops.push({
        id,
        resourceType,
        amount,
        x,
        y,
        age: 0,
      });

      eventBus.emit('loot:spawned', {
        lootId: id,
        resourceType,
        x,
        y,
        sourceEnemyId: enemy.id,
      });
    }
  }
}

export function updateLootCollection(
  state: GameState,
  lootGrid: SpatialGrid<LootDrop>,
  dt: number,
  eventBus: EventBus<CoreEventMap>
): void {
  const { lootDrops, leader, cargo } = state;

  lootGrid.clear();
  for (let i = 0; i < lootDrops.length; i++) {
    const drop = lootDrops[i];
    drop.age += dt;
    lootGrid.insert(drop);
  }

  if (lootDrops.length === 0 || cargo.currentLoad >= cargo.maxCapacity) {
    return;
  }

  lootGrid.queryRadius(leader.x, leader.y, leader.pickupRadius, lootQueryBuffer);
  if (lootQueryBuffer.length === 0) {
    return;
  }

  let removedAny = false;

  for (let i = 0; i < lootQueryBuffer.length; i++) {
    const freeSpace = cargo.maxCapacity - cargo.currentLoad;
    if (freeSpace <= 0) {
      break;
    }

    const drop = lootQueryBuffer[i];
    if (drop.amount <= 0) {
      continue;
    }

    const collected = drop.amount <= freeSpace ? drop.amount : freeSpace;
    drop.amount -= collected;
    cargo.items[drop.resourceType] += collected;
    cargo.currentLoad += collected;

    if (drop.amount <= 0) {
      removedAny = true;
    }

    eventBus.emit('loot:collected', {
      lootId: drop.id,
      resourceType: drop.resourceType,
      amount: collected,
      fromX: drop.x,
      fromY: drop.y,
    });
  }

  if (removedAny) {
    let writeIdx = 0;
    for (let readIdx = 0; readIdx < lootDrops.length; readIdx++) {
      const drop = lootDrops[readIdx];
      if (drop.amount > 0) {
        lootDrops[writeIdx] = drop;
        writeIdx++;
      }
    }
    lootDrops.length = writeIdx;
  }
}

export function updateCampDeliveryAndHealing(
  state: GameState,
  dt: number,
  eventBus: EventBus<CoreEventMap>
): void {
  if (!state.isInCamp) {
    return;
  }

  const { cargo, bank, leader } = state;

  if (cargo.currentLoad > 0) {
    const delivered = {
      leather: cargo.items.leather,
      iron: cargo.items.iron,
      gold: cargo.items.gold,
    };

    bank.leather += delivered.leather;
    bank.iron += delivered.iron;
    bank.gold += delivered.gold;

    cargo.items.leather = 0;
    cargo.items.iron = 0;
    cargo.items.gold = 0;
    cargo.currentLoad = 0;

    eventBus.emit('camp:delivered', { delivered });
  }

  if (leader.hp < leader.maxHp) {
    leader.hp = Math.min(leader.maxHp, leader.hp + LEADER_CAMP_HEAL_PER_SEC * dt);
  }
}

export function updateLeaderFieldRegeneration(
  state: GameState,
  dt: number
): void {
  const { leader } = state;
  if (
    state.isInCamp ||
    leader.hp <= 0 ||
    leader.respawnTimer > 0 ||
    leader.hp >= leader.maxHp ||
    leader.hpRegen <= 0
  ) {
    leader.hpRegenAccumulator = 0;
    return;
  }

  leader.hpRegenAccumulator += leader.hpRegen * dt;
  if (leader.hpRegenAccumulator + 1e-9 >= LEADER_HP_REGEN_STEP) {
    const steps = Math.floor(
      (leader.hpRegenAccumulator + 1e-9) / LEADER_HP_REGEN_STEP
    );
    const healAmount = steps * LEADER_HP_REGEN_STEP;
    leader.hpRegenAccumulator = Math.max(
      0,
      leader.hpRegenAccumulator - healAmount
    );
    leader.hp = Math.min(leader.maxHp, leader.hp + healAmount);
    if (leader.hp >= leader.maxHp) {
      leader.hpRegenAccumulator = 0;
    }
  }
}

export function createInitialLeaderStatBonuses(): LeaderStatBonuses {
  return {
    hp: 0,
    regen: 0,
    speed: 0,
  };
}

export function createInitialUpgrades(): UpgradeLevels {
  return {
    leader_hp: 0,
    leader_regen: 0,
    leader_speed: 0,
    cargo_capacity: 0,
    weapon_hunting_knife: 0,
    weapon_hand_axe: 0,
    weapon_short_bow: 0,
    weapon_hunting_spear: 0,
    weapon_iron_mace: 0,
    weapon_heavy_axe: 0,
    kennel_level: 0,
  };
}

export function createInitialUnitLoadouts(): Record<string, UnitLoadout> {
  return {
    [LEADER_UNIT_ID]: {
      left: LEADER_DEFAULT_LEFT_WEAPON,
      right: LEADER_DEFAULT_RIGHT_WEAPON,
    },
  };
}

export const WEAPON_UPGRADE_MAP: Readonly<Record<WeaponId, UpgradeId>> = {
  hunting_knife: 'weapon_hunting_knife',
  hand_axe: 'weapon_hand_axe',
  short_bow: 'weapon_short_bow',
  hunting_spear: 'weapon_hunting_spear',
  iron_mace: 'weapon_iron_mace',
  heavy_axe: 'weapon_heavy_axe',
};

export const UPGRADE_WEAPON_MAP: Readonly<Partial<Record<UpgradeId, WeaponId>>> =
  {
    weapon_hunting_knife: 'hunting_knife',
    weapon_hand_axe: 'hand_axe',
    weapon_short_bow: 'short_bow',
    weapon_hunting_spear: 'hunting_spear',
    weapon_iron_mace: 'iron_mace',
    weapon_heavy_axe: 'heavy_axe',
  };

export function getUpgradeCost(
  upgradeId: UpgradeId,
  currentLevel: number
): number {
  const cfg = UPGRADES[upgradeId];
  const safeLevel = Math.max(0, Math.floor(currentLevel));
  return Math.floor(cfg.baseCost * Math.pow(cfg.costMultiplier, safeLevel));
}

export function canAffordUpgrade(
  state: Readonly<GameState>,
  upgradeId: UpgradeId
): boolean {
  const requiredWeapon = UPGRADE_WEAPON_MAP[upgradeId];
  if (requiredWeapon && !state.unlockedWeapons.includes(requiredWeapon)) {
    return false;
  }
  const cfg = UPGRADES[upgradeId];
  const currentLevel = state.upgrades[upgradeId];
  if (currentLevel >= cfg.maxLevel) {
    return false;
  }
  const cost = getUpgradeCost(upgradeId, currentLevel);
  return state.bank[cfg.resourceType] >= cost;
}

export function applyUpgradesToState(state: GameState): void {
  const { leader, cargo, upgrades, squadMembers } = state;
  const hpMult = getSquadMaxHpMultiplier(state);

  const prevMaxHp = leader.maxHp;
  const nextMaxHp = Math.round(
    (LEADER_BASE_HP +
      upgrades.leader_hp * UPGRADES.leader_hp.effectPerLevel +
      state.leaderStatBonuses.hp) *
      hpMult
  );
  leader.maxHp = nextMaxHp;

  if (nextMaxHp > prevMaxHp && leader.hp > 0) {
    leader.hp = Math.min(nextMaxHp, leader.hp + (nextMaxHp - prevMaxHp));
  } else if (leader.hp > nextMaxHp) {
    leader.hp = nextMaxHp;
  }

  for (let i = 0; i < squadMembers.length; i++) {
    const member = squadMembers[i];
    if (member.roleId === 'leader') {
      continue;
    }
    const prevMemberMax = member.maxHp;
    const nextMemberMax = Math.round(SQUAD_MEMBERS[member.roleId].maxHp * hpMult);
    member.maxHp = nextMemberMax;
    if (nextMemberMax > prevMemberMax && member.hp > 0) {
      member.hp = Math.min(
        nextMemberMax,
        member.hp + (nextMemberMax - prevMemberMax)
      );
    } else if (member.hp > nextMemberMax) {
      member.hp = nextMemberMax;
    }
  }

  leader.speed =
    LEADER_BASE_SPEED +
    upgrades.leader_speed * UPGRADES.leader_speed.effectPerLevel +
    state.leaderStatBonuses.speed;

  leader.hpRegen =
    LEADER_BASE_HP_REGEN +
    upgrades.leader_regen * UPGRADES.leader_regen.effectPerLevel +
    state.leaderStatBonuses.regen;

  leader.pickupRadius =
    LEADER_BASE_PICKUP_RADIUS +
    upgrades.kennel_level * UPGRADES.kennel_level.effectPerLevel;

  cargo.maxCapacity =
    LEADER_BASE_CARGO_CAPACITY +
    upgrades.cargo_capacity * UPGRADES.cargo_capacity.effectPerLevel;
}

export function purchaseUpgrade(
  state: GameState,
  upgradeId: UpgradeId,
  eventBus: EventBus<CoreEventMap>
): boolean {
  if (!canAffordUpgrade(state, upgradeId)) {
    return false;
  }

  const cfg = UPGRADES[upgradeId];
  const currentLevel = state.upgrades[upgradeId];
  const cost = getUpgradeCost(upgradeId, currentLevel);

  state.bank[cfg.resourceType] -= cost;
  const newLevel = currentLevel + 1;
  state.upgrades[upgradeId] = newLevel;

  applyUpgradesToState(state);

  eventBus.emit('upgrade:purchased', {
    upgradeId,
    newLevel,
    cost,
    resourceType: cfg.resourceType,
  });

  return true;
}

export function grantLeaderStatBonus(
  state: GameState,
  enemy: Readonly<EnemyState>,
  eventBus: EventBus<CoreEventMap>
): boolean {
  const reward = enemy.statReward;
  if (reward === null || reward.amount <= 0) {
    return false;
  }

  const { stat, amount } = reward;
  const maxCap =
    stat === 'hp'
      ? MAX_LEADER_BONUS_HP
      : stat === 'regen'
        ? MAX_LEADER_BONUS_REGEN
        : MAX_LEADER_BONUS_SPEED;

  const rawNext = state.leaderStatBonuses[stat] + amount;
  const clamped = Math.min(maxCap, Math.max(0, rawNext));
  const rounded = Math.round(clamped * 1000) / 1000;
  state.leaderStatBonuses[stat] = rounded;

  applyUpgradesToState(state);

  eventBus.emit('leader:statGained', {
    enemyId: enemy.id,
    stat,
    amount,
    totalBonus: rounded,
    x: enemy.x,
    y: enemy.y,
  });

  return true;
}

export function getEffectiveWeaponDamage(
  weaponId: WeaponId,
  upgrades: Readonly<UpgradeLevels>
): number {
  const baseDamage = WEAPONS[weaponId].damage;
  const upgradeId = WEAPON_UPGRADE_MAP[weaponId];
  const level = upgrades[upgradeId];
  return baseDamage + level * UPGRADES[upgradeId].effectPerLevel;
}

export function canUnlockWeapon(
  state: Readonly<GameState>,
  weaponId: WeaponId
): boolean {
  if (state.unlockedWeapons.includes(weaponId)) {
    return false;
  }
  return state.bank.iron >= WEAPONS[weaponId].unlockCostIron;
}

export function unlockWeapon(
  state: GameState,
  weaponId: WeaponId,
  eventBus: EventBus<CoreEventMap>
): boolean {
  if (!canUnlockWeapon(state, weaponId)) {
    return false;
  }
  const costIron = WEAPONS[weaponId].unlockCostIron;
  state.bank.iron -= costIron;
  state.unlockedWeapons.push(weaponId);

  eventBus.emit('weapon:unlocked', { weaponId, costIron });
  return true;
}

export function equipWeapon(
  state: GameState,
  unitId: string,
  hand: HandSlot,
  weaponId: WeaponId | null,
  eventBus: EventBus<CoreEventMap>
): boolean {
  if (weaponId !== null && !state.unlockedWeapons.includes(weaponId)) {
    return false;
  }
  const unit = findHumanUnitById(state, unitId);
  if (unit === null) {
    return false;
  }

  const slot = hand === 'left' ? unit.leftHand : unit.rightHand;
  slot.weaponId = weaponId;
  slot.cooldownRemaining = 0;
  slot.hitCounter = 0;

  state.unitLoadouts[unitId] = {
    left: unit.leftHand.weaponId,
    right: unit.rightHand.weaponId,
  };

  eventBus.emit('unit:loadoutChanged', { unitId, hand, weaponId });
  return true;
}

export function syncUnitLoadouts(state: GameState): void {
  if (!state.unitLoadouts[LEADER_UNIT_ID]) {
    state.unitLoadouts[LEADER_UNIT_ID] = {
      left: LEADER_DEFAULT_LEFT_WEAPON,
      right: LEADER_DEFAULT_RIGHT_WEAPON,
    };
  }
  const leaderLoadout = state.unitLoadouts[LEADER_UNIT_ID];
  state.leader.leftHand.weaponId = leaderLoadout.left;
  state.leader.rightHand.weaponId = leaderLoadout.right;

  for (let i = 0; i < state.squadMembers.length; i++) {
    const member = state.squadMembers[i];
    if (member.roleId === 'leader') {
      continue;
    }
    const cfg = SQUAD_MEMBERS[member.roleId];
    if (!state.unitLoadouts[member.id]) {
      state.unitLoadouts[member.id] = {
        left: cfg.defaultLeftWeapon,
        right: cfg.defaultRightWeapon,
      };
    }
    const loadout = state.unitLoadouts[member.id];
    member.leftHand.weaponId = loadout.left;
    member.rightHand.weaponId = loadout.right;
  }
}

export function getUnitMaxCompanionSlots(
  unitId: string,
  state?: Readonly<GameState>
): number {
  if (unitId === 'leader') {
    return state ? state.leaderMaxCompanionSlots : LEADER_MAX_COMPANION_SLOTS;
  }
  return SQUAD_MEMBER_MAX_COMPANION_SLOTS;
}

export function findHumanUnitById(
  state: Readonly<GameState>,
  unitId: string
): HumanUnitState | null {
  if (state.leader.id === unitId) {
    return state.leader;
  }
  const { squadMembers } = state;
  for (let i = 0; i < squadMembers.length; i++) {
    if (squadMembers[i].id === unitId) {
      return squadMembers[i];
    }
  }
  return null;
}

export function syncSquadMembers(state: GameState): void {
  const hpMult = getSquadMaxHpMultiplier(state);
  const existingById = new Map<string, HumanUnitState>();
  for (let i = 0; i < state.squadMembers.length; i++) {
    existingById.set(state.squadMembers[i].id, state.squadMembers[i]);
  }

  const nextMembers: HumanUnitState[] = [];
  for (let i = 0; i < state.unlockedSquadIds.length; i++) {
    const memberId = state.unlockedSquadIds[i];
    const existing = existingById.get(memberId);
    if (existing) {
      nextMembers.push(existing);
    } else {
      nextMembers.push(
        createSquadMemberState(
          memberId,
          state.leader,
          state.formationAngle,
          state.worldMinX,
          state.worldMaxX,
          state.worldMinY,
          state.worldMaxY,
          hpMult
        )
      );
    }
    if (!state.unitCompanions[memberId]) {
      state.unitCompanions[memberId] = [];
    }
  }

  state.squadMembers.length = 0;
  for (let i = 0; i < nextMembers.length; i++) {
    state.squadMembers.push(nextMembers[i]);
  }

  syncUnitLoadouts(state);
}

export function canRecruitSquadMember(
  state: Readonly<GameState>,
  memberId: SquadMemberId
): boolean {
  if (state.unlockedSquadIds.includes(memberId)) {
    return false;
  }
  return state.bank.gold >= SQUAD_MEMBERS[memberId].unlockCostGold;
}

export function recruitSquadMember(
  state: GameState,
  memberId: SquadMemberId,
  eventBus: EventBus<CoreEventMap>
): boolean {
  if (!canRecruitSquadMember(state, memberId)) {
    return false;
  }

  const cfg = SQUAD_MEMBERS[memberId];
  state.bank.gold -= cfg.unlockCostGold;
  state.unlockedSquadIds.push(memberId);
  if (!state.unitCompanions[memberId]) {
    state.unitCompanions[memberId] = [];
  }

  syncSquadMembers(state);
  applyUpgradesToState(state);

  eventBus.emit('squad:recruited', {
    memberId,
    costGold: cfg.unlockCostGold,
  });

  return true;
}

export function syncActiveCompanions(state: GameState): void {
  const existingById = new Map<string, CompanionState>();
  for (let i = 0; i < state.companions.length; i++) {
    existingById.set(state.companions[i].id, state.companions[i]);
  }

  const nextCompanions: CompanionState[] = [];
  const appendUnitCompanions = (unit: Readonly<HumanUnitState>): void => {
    const assigned = state.unitCompanions[unit.id];
    if (!assigned || assigned.length === 0) {
      return;
    }
    const maxSlots = getUnitMaxCompanionSlots(unit.id, state);
    const limit = Math.min(assigned.length, maxSlots);
    for (let slotIndex = 0; slotIndex < limit; slotIndex++) {
      const typeId = assigned[slotIndex];
      if (!state.unlockedCompanions.includes(typeId)) {
        continue;
      }
      const companionId = `companion_${unit.id}_${slotIndex}_${typeId}`;
      const existing = existingById.get(companionId);
      if (existing) {
        nextCompanions.push(existing);
      } else {
        nextCompanions.push(
          createCompanionState(
            typeId,
            unit.x,
            unit.y,
            state.worldMinX,
            state.worldMaxX,
            state.worldMinY,
            state.worldMaxY,
            unit.id,
            slotIndex
          )
        );
      }
    }
  };

  appendUnitCompanions(state.leader);
  for (let i = 0; i < state.squadMembers.length; i++) {
    appendUnitCompanions(state.squadMembers[i]);
  }

  state.companions.length = 0;
  for (let i = 0; i < nextCompanions.length; i++) {
    state.companions.push(nextCompanions[i]);
  }

  const leaderAssigned = state.unitCompanions[state.leader.id];
  state.equippedCompanionId =
    leaderAssigned && leaderAssigned.length > 0 ? leaderAssigned[0] : null;
}

export function syncActiveCompanion(state: GameState): void {
  syncActiveCompanions(state);
}

export function canUnlockCompanion(
  state: Readonly<GameState>,
  typeId: CompanionId
): boolean {
  if (state.unlockedCompanions.includes(typeId)) {
    return false;
  }
  return state.bank.leather >= COMPANIONS[typeId].unlockCostLeather;
}

export function assignCompanionToUnit(
  state: GameState,
  unitId: string,
  companionId: CompanionId,
  eventBus: EventBus<CoreEventMap>
): boolean {
  if (!state.unlockedCompanions.includes(companionId)) {
    return false;
  }
  if (findHumanUnitById(state, unitId) === null) {
    return false;
  }

  const maxSlots = getUnitMaxCompanionSlots(unitId, state);
  const current = state.unitCompanions[unitId] ?? [];

  if (maxSlots <= 1) {
    state.unitCompanions[unitId] = [companionId];
  } else if (!current.includes(companionId)) {
    if (current.length < maxSlots) {
      state.unitCompanions[unitId] = [...current, companionId];
    } else {
      state.unitCompanions[unitId] = [...current.slice(1), companionId];
    }
  }

  if (unitId === state.leader.id) {
    state.equippedCompanionId = state.unitCompanions[unitId][0] ?? null;
  }

  syncActiveCompanions(state);
  eventBus.emit('companion:equipped', { typeId: companionId, unitId });
  return true;
}

export function unassignCompanionFromUnit(
  state: GameState,
  unitId: string,
  companionId: CompanionId,
  eventBus: EventBus<CoreEventMap>
): boolean {
  if (findHumanUnitById(state, unitId) === null) {
    return false;
  }

  const current = state.unitCompanions[unitId] ?? [];
  if (!current.includes(companionId)) {
    return false;
  }

  state.unitCompanions[unitId] = current.filter((id) => id !== companionId);

  if (unitId === state.leader.id) {
    state.equippedCompanionId = state.unitCompanions[unitId][0] ?? null;
  }

  syncActiveCompanions(state);

  const remainingIds = new Set<string>();
  for (let i = 0; i < state.companions.length; i++) {
    remainingIds.add(state.companions[i].id);
  }
  for (let i = 0; i < state.enemies.length; i++) {
    const status = state.enemies[i].status;
    if (status.tauntTargetId !== null && !remainingIds.has(status.tauntTargetId)) {
      status.tauntTargetId = null;
      status.tauntTimer = 0;
    }
  }

  eventBus.emit('companion:unequipped', { typeId: companionId, unitId });
  return true;
}

export function unlockCompanion(
  state: GameState,
  typeId: CompanionId,
  eventBus: EventBus<CoreEventMap>
): boolean {
  if (!canUnlockCompanion(state, typeId)) {
    return false;
  }

  const cfg = COMPANIONS[typeId];
  state.bank.leather -= cfg.unlockCostLeather;
  state.unlockedCompanions.push(typeId);

  eventBus.emit('companion:unlocked', { typeId });

  const leaderAssigned = state.unitCompanions[state.leader.id] ?? [];
  if (leaderAssigned.length < getUnitMaxCompanionSlots(state.leader.id, state)) {
    assignCompanionToUnit(state, state.leader.id, typeId, eventBus);
  }

  return true;
}

export function equipCompanion(
  state: GameState,
  typeId: CompanionId,
  eventBus: EventBus<CoreEventMap>
): boolean {
  return assignCompanionToUnit(state, state.leader.id, typeId, eventBus);
}

export function canUnlockZoneGate(
  state: Readonly<GameState>,
  zoneToUnlock: ZoneId
): boolean {
  let targetGate = null;
  for (let i = 0; i < state.gates.length; i++) {
    if (state.gates[i].zoneToUnlock === zoneToUnlock) {
      targetGate = state.gates[i];
      break;
    }
  }
  if (!targetGate || targetGate.isUnlocked) {
    return false;
  }

  // Direction-independent Euclidean proximity check to the locked gate
  const distToGate = Math.hypot(
    state.leader.x - targetGate.x,
    state.leader.y - targetGate.y
  );
  if (distToGate > GATE_INTERACT_DISTANCE) {
    return false;
  }

  if (zoneToUnlock > 2) {
    const prevZone = (zoneToUnlock - 1) as ZoneId;
    if (!state.unlockedZones.includes(prevZone)) {
      return false;
    }
  }

  if (!state.defeatedBosses.includes(targetGate.requiredBossId)) {
    return false;
  }

  const { cost } = targetGate;
  return (
    state.bank.leather >= cost.leather &&
    state.bank.iron >= cost.iron &&
    state.bank.gold >= cost.gold
  );
}

export function unlockZoneGate(
  state: GameState,
  zoneToUnlock: ZoneId,
  eventBus: EventBus<CoreEventMap>
): boolean {
  if (!canUnlockZoneGate(state, zoneToUnlock)) {
    return false;
  }

  let targetGate = null;
  for (let i = 0; i < state.gates.length; i++) {
    if (state.gates[i].zoneToUnlock === zoneToUnlock) {
      targetGate = state.gates[i];
      break;
    }
  }
  if (!targetGate) {
    return false;
  }

  state.bank.leather -= targetGate.cost.leather;
  state.bank.iron -= targetGate.cost.iron;
  state.bank.gold -= targetGate.cost.gold;

  targetGate.isUnlocked = true;
  if (!state.unlockedZones.includes(zoneToUnlock)) {
    state.unlockedZones.push(zoneToUnlock);
    state.unlockedZones.sort((a, b) => a - b);
  }

  state.leaderMaxCompanionSlots = state.unlockedZones.includes(3)
    ? LEADER_ZONE3_COMPANION_SLOTS
    : LEADER_MAX_COMPANION_SLOTS;

  eventBus.emit('zone:unlocked', { zoneId: zoneToUnlock });
  return true;
}
