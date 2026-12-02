/**
 * ServiceRooms: the match service's own room registry (its admin API creates rooms here), for tests, receipts, the
 * soak and the LAN helper. It does for the match service what the Room Durable Object does for a room — hold a
 * roster, sign seat tokens with the shared secret, start the actor and receive the verdict — with nothing persistent.
 * Not the room protocol: that is `server/rooms/localRoomService.ts` (`LocalRoomService`, renamed apart in arch-7).
 */
import type { CloseReasonId } from '../../src/mp/wire/constants.ts';
import type { ActorBotSpec, ActorSeatSpec, MatchActor, MatchActorOptions, MatchVerdict } from './matchActor.ts';
import { signSeatToken, type SeatClaims } from './seatToken.ts';
import type { MatchService } from './service.ts';
import { silentLogger, type Logger } from './log.ts';

interface ServiceRoomSeat {
  playerId: string;
  name: string;
  team: 'alpha' | 'bravo' | 'spectator';
  specId: string;
  seat?: number;
}

export interface ServiceRoomOptions {
  roomId?: string;
  mapId: string;
  /** The rules the room's match plays (its mode is the ruleset's; arch-33: never made up by the actor). */
  ruleset: MatchActorOptions['ruleset'];
  seed?: number;
  seats: ServiceRoomSeat[];
  bots?: ActorBotSpec[];
  countdownS?: number;
  battleLimitS?: number;
  world?: MatchActorOptions['world'];
  tokenTtlMs?: number;
  autoStart?: boolean;
  endedLingerTicks?: number;
}

interface ServiceRoom {
  roomId: string;
  actor: MatchActor;
  seats: ActorSeatSpec[];
  /** playerId -> signed seat token. */
  tokens: Map<string, string>;
  claims: Map<string, SeatClaims>;
}

export interface ServiceRooms {
  readonly verdicts: MatchVerdict[];
  createRoom(options: ServiceRoomOptions): ServiceRoom;
  /** Issue (or re-issue) a token for a seated player, e.g. for a reconnect test. */
  issueToken(room: ServiceRoom, playerId: string, ttlMs?: number): string;
  closeRoom(roomId: string, reason?: CloseReasonId): boolean;
}

let roomCounter = 0;

export function createServiceRooms({
  service,
  seatSecret,
  wallClock = () => Date.now(),
  log = silentLogger,
}: {
  service: MatchService;
  seatSecret: string;
  wallClock?: () => number;
  log?: Logger;
}): ServiceRooms {
  const verdicts: MatchVerdict[] = [];
  const rooms = new Map<string, ServiceRoom>();

  function sign(room: ServiceRoom, spec: ActorSeatSpec, ttlMs: number): { token: string; claims: SeatClaims } {
    const iat = wallClock();
    const claims: SeatClaims = {
      v: 1, roomId: room.roomId, seat: spec.seat, playerId: spec.playerId, name: spec.name.slice(0, 32) || spec.playerId,
      team: spec.team, specId: spec.specId, iat, exp: iat + ttlMs,
    };
    return { token: signSeatToken(seatSecret, claims), claims };
  }

  return {
    verdicts,
    createRoom(options) {
      const roomId = options.roomId ?? `local-${++roomCounter}`;
      const used = new Set<number>();
      const seats: ActorSeatSpec[] = options.seats.map((seat, index) => {
        let number = seat.seat ?? index;
        while (used.has(number)) number++;
        used.add(number);
        return { seat: number, playerId: seat.playerId, name: seat.name, team: seat.team, specId: seat.specId };
      });
      const room: ServiceRoom = { roomId, actor: null as unknown as MatchActor, seats, tokens: new Map(), claims: new Map() };
      room.actor = service.createActor({
        roomId, mapId: options.mapId, ruleset: options.ruleset, seed: options.seed ?? 6000, seats, bots: options.bots,
        countdownS: options.countdownS, battleLimitS: options.battleLimitS, world: options.world,
        autoStart: options.autoStart, endedLingerTicks: options.endedLingerTicks,
        onVerdict: (verdict) => {
          verdicts.push(verdict);
          log.info('room verdict', { room: roomId, result: verdict.result, reason: verdict.reason });
        },
      });
      const ttlMs = options.tokenTtlMs ?? 24 * 3600 * 1000;
      for (const spec of seats) {
        const issued = sign(room, spec, ttlMs);
        room.tokens.set(spec.playerId, issued.token);
        room.claims.set(spec.playerId, issued.claims);
      }
      rooms.set(roomId, room);
      return room;
    },
    issueToken(room, playerId, ttlMs = 24 * 3600 * 1000) {
      const spec = room.seats.find((seat) => seat.playerId === playerId);
      if (!spec) throw new Error(`no seat for ${playerId}`);
      const issued = sign(room, spec, ttlMs);
      room.tokens.set(playerId, issued.token);
      room.claims.set(playerId, issued.claims);
      return issued.token;
    },
    closeRoom(roomId, reason) {
      rooms.delete(roomId);
      return service.removeActor(roomId, reason);
    },
  };
}
