/**
 * 공모전 심사 시스템 - 최종(2차) 제출 폼 응답 연동 (Apps Script 웹 앱)
 *
 * 응답 시트 없이 구글 폼 응답을 바로 읽습니다.
 * 붙일 곳: 2차 최종 제출 폼 편집 화면 > 오른쪽 위 점 3개 > Apps Script (폼에 붙인 프로젝트)
 *          또는 독립 프로젝트로 만들고 아래 FORM_ID에 폼 ID(/forms/d/와 /edit 사이)를 넣기
 *
 * 설정 (1회)
 *  1) 프로젝트 설정 > 스크립트 속성 > SYNC_KEY = 임의의 긴 문자열(서버 .env의 FORM_SYNC_KEY_R2 또는 FORM_SYNC_KEY와 같게)
 *  2) 배포 > 새 배포 > 유형: 웹 앱, 실행 사용자: 나(폼 소유자/편집자), 액세스 권한: 모든 사용자
 *  3) 발급된 웹 앱 URL(…/exec)을 서버 .env의 FORM_SYNC_URL_R2에 넣기 (R2 = 관리자 화면의 2차 심사 구분 ID)
 *
 * 보내는 항목: 타임스탬프, 출품 분야, 결과물명, 대표자 성명·학과, 파일 업로드 문항(파일 이름·링크), 대용량 링크
 * 보내지 않는 항목: 응답자 이메일, 팀 구성(학번·연락처), 계정 ID, 실행 환경 설명, 확인 문항 등 위 목록 외 전부
 * SYNC_KEY가 맞지 않으면 아무것도 보내지 않습니다.
 */

var FORM_ID = ''; // 폼에 붙인 프로젝트면 비워 둠

// [문항 제목의 앞부분(공백 무시), 보낼 때 쓰는 제목] — 파일 업로드 문항은 제목 그대로 모두 보냄
var TEXT_ITEMS = [
  ['출품분야', '출품 분야'],
  ['결과물명', '결과물명'],
  ['대표자성명', '대표자 성명'],
  ['대표자학과', '대표자 학과'],
  ['대용량', '대용량 링크']
];

function doGet(e) {
  var key = PropertiesService.getScriptProperties().getProperty('SYNC_KEY');
  if (!key || !e || !e.parameter || e.parameter.key !== key) return json_({ error: 'unauthorized' });

  var form = FORM_ID ? FormApp.openById(FORM_ID) : FormApp.getActiveForm();
  var nameCache = {};
  var rows = form.getResponses().map(function (resp) {
    var o = { '타임스탬프': resp.getTimestamp().toISOString() };
    resp.getItemResponses().forEach(function (ir) {
      var item = ir.getItem();
      var title = item.getTitle();
      if (item.getType() === FormApp.ItemType.FILE_UPLOAD) {
        var ids = ir.getResponse() || [];
        var files = ids.map(function (id) {
          if (!(id in nameCache)) { try { nameCache[id] = DriveApp.getFileById(id).getName(); } catch (err) { nameCache[id] = ''; } }
          return { name: nameCache[id], url: 'https://drive.google.com/open?id=' + id };
        });
        o[title] = (o[title] || []).concat(files); // 같은 제목 문항(분야별 발표 자료 등)은 합침
        return;
      }
      var t = title.replace(/\s/g, '');
      for (var i = 0; i < TEXT_ITEMS.length; i++) {
        if (t.indexOf(TEXT_ITEMS[i][0]) === 0) {
          var v = ir.getResponse();
          v = String(Array.isArray(v) ? v.join(', ') : (v == null ? '' : v));
          if (TEXT_ITEMS[i][0] === '대표자학과' && /\d{6,}/.test(v)) v = '';
          o[TEXT_ITEMS[i][1]] = v;
          break;
        }
      }
    });
    return o;
  });
  return json_({ ok: true, generatedAt: new Date().toISOString(), rows: rows });
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
