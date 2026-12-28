// Quy tắc gộp danh sách giữa hai máy.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import merging from '../src/merge.js';

const { clean, firstBase, merge } = merging;
const A = (id, o = {}) => ({ id, name: id, url: `https://${id}.x/`, repo: '', desc: '', pinned: false, hidden: false, ...o });
const ids = list => list.map(a => a.id).join();
const base = [A('a'), A('b')];

test('bỏ ở một máy thì bỏ ở cả hai, trừ khi máy kia vừa sửa', () => {
  assert.equal(ids(merge(base, [A('a')], base)), 'a');
  assert.equal(ids(merge(base, base, [A('b')])), 'b');
  assert.equal(ids(merge(base, [A('a')], [A('a'), A('b', { name: 'mới' })])), 'a,b');
});
test('hai máy sửa hai chỗ khác nhau thì giữ cả hai', () => {
  const m = merge(base, [A('a', { pinned: true }), A('b')], [A('a', { name: 'N' }), A('b'), A('c')]);
  assert.equal(ids(m), 'a,b,c'); assert.equal(m[0].pinned, true); assert.equal(m[0].name, 'N');
});
test('lần nối đầu chỉ góp thêm ứng dụng tự thêm ở máy này', () => {
  const local = [A('d1'), A('d2', { pinned: true }), A('x1', { url: 'https://same.x/' }), A('mine')], remote = [A('d2'), A('y1', { url: 'https://same.x/' })];
  assert.equal(ids(merge(firstBase(local, remote, [A('d1'), A('d2')]), local, remote)), 'd2,y1,mine');
});
test('bản gộp không dùng chung dữ liệu với bản gốc; mục hỏng bị bỏ', () => {
  const remote = [A('z')]; merge([], [], remote)[0].pinned = true;
  assert.equal(remote[0].pinned, false);
  assert.equal(clean([{ id: 'q', name: 'q', url: 'javascript:1' }, null, A('a'), A('a')]).length, 1);
});
