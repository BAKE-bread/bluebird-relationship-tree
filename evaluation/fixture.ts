import { exampleSnapshot } from '../src/model/examples'
import { branchIds, buildTree } from '../src/model/tree'
import type { BranchId, PeerEvidence } from '../src/model/tree'

const snapshot = exampleSnapshot()
const result = buildTree(snapshot, 30, 'all', snapshot.asOf, 'Asia/Tokyo')

// Separate test labels describe what each branch should answer in this fictional scenario.
const expected: Record<BranchId, string[]> = {
  lists: ['linbuilds', 'mika_archive'],
  replies: ['haru_dev', 'peach_proto'],
  visits: ['yuzu_pixel', 'nami_journal'],
  timeline: ['studio_ao', 'lulu_daily'],
  connections: ['linbuilds', 'haru_dev'],
}

const handles = (peers: PeerEvidence[]) => peers.map((peer) => peer.account.handle || peer.account.id)
const likesOnly = handles(result.people.filter((person) => person.likes > 0).sort((a, b) => b.likes - a.likes))

export default {
  synthetic: true,
  k: 3,
  cases: branchIds.map((branch) => ({ branch, expected: expected[branch], rankings: {
    evidence_tree: handles(result.branches[branch]), likes_only: likesOnly,
  } })),
}
