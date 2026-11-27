import { describe, expect, it } from 'vitest';
import { aiConfigSchema } from '../config';

describe('ai config topic_cluster_k bound', () => {
  const topicClusterK = aiConfigSchema.shape.topic_cluster_k;

  it('accepts the default and the max', () => {
    expect(topicClusterK.parse(undefined)).toBe(8);
    expect(topicClusterK.parse(1)).toBe(1);
    expect(topicClusterK.parse(64)).toBe(64);
  });

  it('rejects a k above the max so a fat-fingered value cannot run unbounded', () => {
    expect(topicClusterK.safeParse(65).success).toBe(false);
    expect(topicClusterK.safeParse(10_000).success).toBe(false);
  });
});
