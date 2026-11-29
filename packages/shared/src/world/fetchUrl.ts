/**
 * ワールドの URL から、中身を読む URL。貼られた URL（ワールドの正規の URL）は変えず、読むときだけ使う。
 * backend（YAML・lock・署名の取得）・素材の URL（assetBaseOf）・エディタのコピーが同じ規則を使う。
 */

const GITHUB_BLOB_RE = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)$/;

/** GitHub の blob の URL（HTML のページ）を raw.githubusercontent.com の URL にする（それ以外はそのまま） */
export function toRawGitHubUrl(url: string): string {
    const m = GITHUB_BLOB_RE.exec(url);
    return m ? `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}/${m[4]}` : url;
}
