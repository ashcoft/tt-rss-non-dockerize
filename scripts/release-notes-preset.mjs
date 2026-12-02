/**
 * Conventional Commits preset that also reports commits without a
 * `type(scope):` prefix. The repository accepts plain subjects (and PR merge
 * commits), so without this they produced an empty release body.
 */
import conventionalCommits from 'conventional-changelog-conventionalcommits';

export default async function releaseNotesPreset() {
  const config = await conventionalCommits({
    types: [
      { type: 'feat', section: 'Features' },
      { type: 'fix', section: 'Bug Fixes' },
      { type: 'perf', section: 'Performance Improvements' },
      { type: 'refactor', section: 'Code Refactoring' },
      { type: 'docs', section: 'Documentation' },
      { type: 'build', section: 'Build System' },
      { type: 'ci', section: 'Continuous Integration' },
      { type: 'revert', section: 'Reverts' },
      { type: 'chore', section: 'Maintenance', hidden: true },
      { type: 'changes', section: 'Changes' },
    ],
  });

  // PR merge commits only repeat the commits inside the PR.
  config.commits = { ignore: '^Merge (pull request|branch|remote-tracking)', merges: false };
  const baseTransform = config.writer.transform;

  config.writer.transform = (commit, context) => {
    const entry = {
      ...commit,
      notes: commit.notes ?? [],
    };

    if (!entry.type) {
      entry.type = 'changes';
      entry.subject = entry.header;
    }

    return baseTransform(entry, context);
  };

  return config;
}
