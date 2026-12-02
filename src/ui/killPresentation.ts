import { t } from './i18n.ts';

export interface KillContext {
  cause?: string | null;
  drone?: boolean;
  killerId?: string | null;
  victimId: string;
  killerTeam?: string;
  victimTeam?: string;
  playerId?: string | null;
  /** (aircraft-solid-277) the authority's verdict that the kill was its own side's (an aircraft's team kill): the victim
   *  is no hull with a team the HUD knows. */
  friendly?: boolean;
}

function killRelationship(context: KillContext): 'self' | 'friendly' | 'you' | 'victim' | null {
  if (context.killerId === context.victimId) return 'self';
  if (context.friendly || (context.killerId && context.killerTeam != null && context.killerTeam === context.victimTeam)) return 'friendly';
  if (context.playerId == null) return null;
  if (context.killerId === context.playerId) return 'you';
  return context.victimId === context.playerId ? 'victim' : null;
}

/** Physical cause and relationship are separate: a friendly drone can rack a tank. */
export function killPresentation(context: KillContext) {
  const cause = context.cause === 'ammorack' ? 'ammorack' : context.drone ? 'drone' : context.cause || 'shot';
  const icon = ({ ammorack: 'ammoRack', drone: 'modeDrone', ram: 'killRam', ringout: 'killFall', fire: 'statusFire', impact: 'damage', fall: 'killFall' } as Record<string, string>)[cause] || 'skull';
  // (sword-tanks-281) a blade's kill is named; it keeps the skull until the icon set has a blade
  const label = t(`hud.kill.${['ammorack','drone','ram','blade','ringout','fire','impact','fall'].includes(cause) ? cause : 'shot'}`);
  const relation = killRelationship(context);
  return { cause, icon, label, relation, relationIcon: relation === 'self' ? 'killSelf' : relation === 'friendly' ? 'killFriendly' : 'player', relationLabel: relation ? t(`hud.kill.${relation}`) : '' };
}

