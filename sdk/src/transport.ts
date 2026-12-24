/**
 * Native messaging transport: speaks the WebExtensions length-prefixed
 * JSON protocol (4-byte little-endian length + UTF-8 JSON) to the
 * zen-agentic-native binary over stdin/stdout.
 */
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import {
    ChildProcessLike,
    MessageError,
    NativeHostError,
    NativeMessage,
} from './types';

const MAX_MESSAGE_SIZE = 1024 * 1024; // mirrors ipc.rs MAX_MESSAGE_SIZE
const DEFAULT_TIMEOUT_MS = 15000;

export interface TransportOptions {
    binaryPath: string;
    timeoutMs?: number;
    spawn?: (command: string, args: string[]) => ChildProcessLike;
}

interface PendingRequest {
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
    timer: NodeJS.Timeout;
}

export class NativeTransport extends EventEmitter {
    private proc: ChildProcessLike | null = null;
    private readonly opts: TransportOptions;
    private readonly pending = new Map<string, PendingRequest>();
    private buffer = Buffer.alloc(0);
    private nextId = 1;
    private closed = false;

    constructor(opts: TransportOptions) {
        super();
        this.opts = opts;
    }

    /** Start the native host process. */
    start(): void {
        if (this.proc) return;

        const spawnFn = this.opts.spawn ?? ((cmd: string, args: string[]) =>
            spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'] }) as unknown as ChildProcessLike);

        this.proc = spawnFn(this.opts.binaryPath, []);

        this.proc.stdout!.on('data', (chunk: Buffer) => this.onData(chunk));
        this.proc.stderr!.on('data', (chunk: Buffer) => {
            this.emit('stderr', chunk.toString());
        });
        this.proc.on('exit', (code: unknown) => this.onExit(code));
        this.proc.on('error', (err: unknown) => this.onError(err));
    }

    /** Send a request and await the matching response. */
    async request(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
        if (!this.proc) this.start();
        if (this.closed) throw new Error('Transport is closed');

        const id = `sdk_${this.nextId++}`;
        const message: NativeMessage = { id, method, params };

        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.pending.delete(id);
                reject(new Error(`Request ${method} timed out after ${this.opts.timeoutMs ?? DEFAULT_TIMEOUT_MS}ms`));
            }, this.opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);

            this.pending.set(id, { resolve, reject, timer });

            const json = JSON.stringify(message);
            const payload = Buffer.from(json, 'utf8');
            if (payload.length > MAX_MESSAGE_SIZE) {
                clearTimeout(timer);
                this.pending.delete(id);
                reject(new Error(`Message size ${payload.length} exceeds maximum ${MAX_MESSAGE_SIZE}`));
                return;
            }

            const frame = Buffer.alloc(4 + payload.length);
            frame.writeUInt32LE(payload.length, 0);
            payload.copy(frame, 4);

            this.proc!.stdin!.write(frame);
        });
    }

    /** Shut down the host process and reject all pending requests. */
    close(): void {
        this.closed = true;
        for (const [id, pending] of this.pending) {
            clearTimeout(pending.timer);
            pending.reject(new Error('Transport closed'));
            this.pending.delete(id);
        }
        if (this.proc) {
            try {
                this.proc.kill();
            } catch {
                // already dead
            }
            this.proc = null;
        }
    }

    // ------------------------------------------------------------
    // Internals
    // ------------------------------------------------------------

    private onData(chunk: Buffer): void {
        this.buffer = Buffer.concat([this.buffer, chunk]);

        while (true) {
            if (this.buffer.length < 4) return;
            const length = this.buffer.readUInt32LE(0);
            if (length > MAX_MESSAGE_SIZE) {
                // Protocol violation: reject everything and close.
                this.rejectAll(new Error(`Host sent oversized frame: ${length} bytes`));
                this.close();
                return;
            }
            if (this.buffer.length < 4 + length) return;

            const payload = this.buffer.subarray(4, 4 + length);
            this.buffer = this.buffer.subarray(4 + length);

            let message: NativeMessage;
            try {
                message = JSON.parse(payload.toString('utf8')) as NativeMessage;
            } catch (err) {
                this.rejectAll(new Error(`Invalid JSON from host: ${(err as Error).message}`));
                return;
            }

            this.dispatch(message);
        }
    }

    private dispatch(message: NativeMessage): void {
        const pending = this.pending.get(message.id);
        if (!pending) {
            // Unsolicited message (host push); surface it.
            this.emit('message', message);
            return;
        }
        clearTimeout(pending.timer);
        this.pending.delete(message.id);

        if (message.error) {
            const e = message.error as MessageError;
            pending.reject(new NativeHostError(e.code, e.message));
        } else {
            pending.resolve(message.result);
        }
    }

    private onExit(code: unknown): void {
        this.closed = true;
        this.rejectAll(new Error(`Native host exited with code ${code}`));
        this.emit('exit', code);
    }

    private onError(err: unknown): void {
        this.closed = true;
        this.rejectAll(err instanceof Error ? err : new Error(String(err)));
        this.emit('error', err);
    }

    private rejectAll(error: Error): void {
        for (const [id, pending] of this.pending) {
            clearTimeout(pending.timer);
            pending.reject(error);
            this.pending.delete(id);
        }
    }
}