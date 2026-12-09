import { describe, expect, it } from 'vitest'
import { checkCloudUrlForBuild, effectiveCloudUrl } from './cloudUrlCheck'

const URL = 'https://abc123xyz.dexie.cloud'

describe('checkCloudUrlForBuild', () => {
  it('fails a production build without a URL', () => {
    expect(checkCloudUrlForBuild({ VERCEL_ENV: 'production' })).toMatch(/設定されていません/)
    expect(checkCloudUrlForBuild({ VERCEL_ENV: 'production', VITE_DEXIE_CLOUD_URL: '' })).toMatch(
      /設定されていません/,
    )
  })

  it('fails a production build with a malformed URL', () => {
    for (const bad of [
      'https://abc123xyz.dexie.cloud/',
      'http://abc123xyz.dexie.cloud',
      'https://ABC.dexie.cloud',
      'https://abc.example.com',
      ' https://abc123xyz.dexie.cloud',
    ]) {
      expect(checkCloudUrlForBuild({ VERCEL_ENV: 'production', VITE_DEXIE_CLOUD_URL: bad })).toMatch(
        /形が違います/,
      )
    }
  })

  it('passes a production build with a well-formed URL', () => {
    expect(checkCloudUrlForBuild({ VERCEL_ENV: 'production', VITE_DEXIE_CLOUD_URL: URL })).toBeNull()
  })

  it('passes a production build without a URL when sync is switched off', () => {
    expect(checkCloudUrlForBuild({ VERCEL_ENV: 'production', DEXIE_CLOUD_SYNC_OFF: '1' })).toBeNull()
  })

  it('passes a production build with a URL when sync is switched off', () => {
    expect(
      checkCloudUrlForBuild({
        VERCEL_ENV: 'production',
        DEXIE_CLOUD_SYNC_OFF: '1',
        VITE_DEXIE_CLOUD_URL: URL,
      }),
    ).toBeNull()
  })

  it('does not check preview builds', () => {
    expect(checkCloudUrlForBuild({ VERCEL_ENV: 'preview' })).toBeNull()
    expect(checkCloudUrlForBuild({ VERCEL_ENV: 'preview', VITE_DEXIE_CLOUD_URL: 'oops' })).toBeNull()
  })

  it('does not check local builds', () => {
    expect(checkCloudUrlForBuild({})).toBeNull()
    expect(checkCloudUrlForBuild({ VITE_DEXIE_CLOUD_URL: 'oops' })).toBeNull()
  })
})

describe('effectiveCloudUrl', () => {
  it('returns the URL when sync is on', () => {
    expect(effectiveCloudUrl({ VITE_DEXIE_CLOUD_URL: URL })).toBe(URL)
    expect(effectiveCloudUrl({ VITE_DEXIE_CLOUD_URL: URL, DEXIE_CLOUD_SYNC_OFF: '0' })).toBe(URL)
    expect(effectiveCloudUrl({})).toBe('')
  })

  it('returns an empty string when sync is switched off', () => {
    expect(effectiveCloudUrl({ VITE_DEXIE_CLOUD_URL: URL, DEXIE_CLOUD_SYNC_OFF: '1' })).toBe('')
  })
})
