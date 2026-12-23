import assert from 'node:assert/strict';
import test from 'node:test';
import { TrackParser, parseDevices } from '../src/main/adb.js';
import { DeviceMessageParser, VideoStreamParser, serializeControl } from '../src/main/protocol.js';

test('video stream is parsed whatever the chunk boundaries', () => {
  const name = Buffer.alloc(64);
  name.write('Pixel');
  const session = Buffer.from([0x80, 0, 0, 0, 0, 0, 4, 0, 0, 0, 8, 0]);
  const config = Buffer.from([0x40, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 9, 9]);
  const key = Buffer.from([0x20, 0, 0, 1, 0, 0, 0, 5, 0, 0, 0, 3, 1, 2, 3]);
  const all = Buffer.concat([Buffer.from([0]), name, Buffer.from('h264'), session, config, key]);
  for (const step of [1, 7, 13, all.length]) {
    const got = [];
    const p = new VideoStreamParser({
      onName: (n) => got.push(n),
      onSize: (w, h) => got.push([w, h]),
      onPacket: (k) => got.push([k.config, k.key, k.pts, [...k.data]]),
    });
    for (let i = 0; i < all.length; i += step) p.push(all.subarray(i, i + step));
    assert.deepEqual(got[0], 'Pixel');
    assert.deepEqual(got[1], [1024, 2048]);
    assert.deepEqual(got[2], [true, false, 0, [9, 9]]);
    assert.deepEqual(got[3], [false, true, 2 ** 32 + 5, [1, 2, 3]]);
  }
});

test('control messages match the scrcpy layout', () => {
  const hex = (m) => serializeControl(m).toString('hex');
  assert.equal(hex({ type: 'key', action: 1, keycode: 66, repeat: 5, meta: 0x41 }), '00' + '01' + '00000042' + '00000005' + '00000041');
  assert.equal(hex({ type: 'text', text: 'hi' }), '01' + '00000002' + '6869');
  assert.equal(
    hex({ type: 'touch', action: 0, pointerId: -2, x: 100, y: 200, width: 1080, height: 1920 }),
    '02' + '00' + 'fffffffffffffffe' + '00000064' + '000000c8' + '0438' + '0780' + 'ffff' + '00000000' + '00000000',
  );
  assert.equal(
    hex({ type: 'scroll', x: 260, y: 1026, width: 1080, height: 1920, h: 16, v: -16 }),
    '03' + '00000104' + '00000402' + '0438' + '0780' + '7fff' + '8000' + '00000000',
  );
  assert.equal(hex({ type: 'setClipboard', text: 'é', paste: true }), '09' + '0000000000000000' + '01' + '00000002' + 'c3a9');
  assert.equal(hex({ type: 'rotate' }), '0b');
  assert.throws(() => serializeControl({ type: 'toString' }));
});

test('long text is never cut inside a character', () => {
  const b = serializeControl({ type: 'text', text: 'ế'.repeat(200) });
  assert.equal(b.length, 305);
  assert.ok(!b.toString('utf8', 5).includes('\ufffd'));
});

test('clipboard message split over two chunks', () => {
  const got = [];
  const p = new DeviceMessageParser((t) => got.push(t));
  const msg = Buffer.from([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 104, 105]);
  p.push(msg.subarray(0, 12));
  p.push(msg.subarray(12));
  assert.deepEqual(got, ['hi']);
});

test('adb device list', () => {
  const list = parseDevices(
    'AB12CD34               device product:tablet model:TB_320 device:x transport_id:8\n' +
      '192.168.1.5:5555 offline\nemulator-5554 unauthorized transport_id:3\n',
  );
  assert.deepEqual(list.map((d) => [d.serial, d.state, d.model, d.kind]), [
    ['AB12CD34', 'device', 'TB 320', 'usb'],
    ['192.168.1.5:5555', 'offline', '192.168.1.5:5555', 'wifi'],
    ['emulator-5554', 'unauthorized', 'emulator-5554', 'emulator'],
  ]);
});

test('track-devices output of adb.exe, with its extra carriage returns', () => {
  const got = [];
  const p = new TrackParser((l) => got.push(l.map((d) => `${d.serial} ${d.state}`)));
  const out = Buffer.from('000cAB12 device\r\n0000000dAB12 offline\r\n');
  for (const b of out) assert.ok(p.push(Buffer.from([b])));
  assert.deepEqual(got, [['AB12 device'], [], ['AB12 offline']]);
  assert.equal(p.push(Buffer.from('error')), false);
});
