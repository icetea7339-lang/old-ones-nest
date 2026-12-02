import os
from pathlib import Path
from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_CELL_VERTICAL_ALIGNMENT
from docx.enum.section import WD_SECTION
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

OUT = Path(__file__).resolve().parents[2] / 'output' / '부활_0.5_개발검토보고서.docx'
os.makedirs(os.path.dirname(OUT), exist_ok=True)
if os.path.exists(OUT):
    raise FileExistsError(OUT)

doc = Document()
sec = doc.sections[0]
sec.page_width = Inches(8.27)
sec.page_height = Inches(11.69)
sec.top_margin = Inches(.72)
sec.bottom_margin = Inches(.68)
sec.left_margin = Inches(.78)
sec.right_margin = Inches(.78)
sec.header_distance = Inches(.34)
sec.footer_distance = Inches(.34)

NAVY = '183A56'
BLUE = '2E6C8E'
PALE = 'EAF1F5'
PALE2 = 'F5F8FA'
INK = '23313B'
GRAY = '5B6870'
LIGHT = 'D6E0E6'
WHITE = 'FFFFFF'

def set_font(run, size=None, bold=None, color=None, name='맑은 고딕'):
    run.font.name = name
    run._element.rPr.rFonts.set(qn('w:eastAsia'), name)
    if size is not None:
        run.font.size = Pt(size)
    if bold is not None:
        run.bold = bold
    if color:
        run.font.color.rgb = RGBColor.from_string(color)

def set_style_font(style, size, color=INK, bold=False):
    style.font.name = '맑은 고딕'
    style._element.rPr.rFonts.set(qn('w:eastAsia'), '맑은 고딕')
    style.font.size = Pt(size)
    style.font.color.rgb = RGBColor.from_string(color)
    style.font.bold = bold

styles = doc.styles
set_style_font(styles['Normal'], 10.5)
styles['Normal'].paragraph_format.space_after = Pt(5)
styles['Normal'].paragraph_format.line_spacing = 1.12
set_style_font(styles['Title'], 25, NAVY, True)
styles['Title'].paragraph_format.space_after = Pt(4)
set_style_font(styles['Subtitle'], 11, GRAY)
styles['Subtitle'].paragraph_format.space_after = Pt(12)
set_style_font(styles['Heading 1'], 16, NAVY, True)
styles['Heading 1'].paragraph_format.space_before = Pt(13)
styles['Heading 1'].paragraph_format.space_after = Pt(5)
styles['Heading 1'].paragraph_format.keep_with_next = True
set_style_font(styles['Heading 2'], 12, BLUE, True)
styles['Heading 2'].paragraph_format.space_before = Pt(8)
styles['Heading 2'].paragraph_format.space_after = Pt(3)
styles['Heading 2'].paragraph_format.keep_with_next = True
for sn in ['List Bullet', 'List Number']:
    st = styles[sn]
    st.font.name = '맑은 고딕'
    st._element.rPr.rFonts.set(qn('w:eastAsia'), '맑은 고딕')
    st.font.size = Pt(10.5)
    st.font.color.rgb = RGBColor.from_string(INK)
    st.paragraph_format.space_after = Pt(3)
    st.paragraph_format.line_spacing = 1.1

def shade(cell, fill):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = tcPr.find(qn('w:shd'))
    if shd is None:
        shd = OxmlElement('w:shd')
        tcPr.append(shd)
    shd.set(qn('w:fill'), fill)

def cell_margins(cell, top=90, start=110, bottom=90, end=110):
    tc = cell._tc
    tcPr = tc.get_or_add_tcPr()
    tcMar = tcPr.first_child_found_in('w:tcMar')
    if tcMar is None:
        tcMar = OxmlElement('w:tcMar')
        tcPr.append(tcMar)
    for m, v in [('top',top),('start',start),('bottom',bottom),('end',end)]:
        node = tcMar.find(qn('w:'+m))
        if node is None:
            node = OxmlElement('w:'+m)
            tcMar.append(node)
        node.set(qn('w:w'), str(v))
        node.set(qn('w:type'), 'dxa')

def set_repeat_table_header(row):
    trPr = row._tr.get_or_add_trPr()
    tblHeader = OxmlElement('w:tblHeader')
    tblHeader.set(qn('w:val'), 'true')
    trPr.append(tblHeader)

def set_cell_borders(table):
    tblPr = table._tbl.tblPr
    borders = tblPr.first_child_found_in('w:tblBorders')
    if borders is None:
        borders = OxmlElement('w:tblBorders')
        tblPr.append(borders)
    for edge in ('top','left','bottom','right','insideH','insideV'):
        el = OxmlElement('w:'+edge)
        el.set(qn('w:val'), 'single')
        el.set(qn('w:sz'), '4')
        el.set(qn('w:space'), '0')
        el.set(qn('w:color'), LIGHT)
        borders.append(el)

def add_table(headers, rows, widths, font_size=9.2):
    table = doc.add_table(rows=1, cols=len(headers))
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    set_cell_borders(table)
    for j, h in enumerate(headers):
        c = table.rows[0].cells[j]
        c.width = Inches(widths[j])
        shade(c, NAVY)
        c.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
        cell_margins(c)
        p = c.paragraphs[0]
        p.paragraph_format.space_after = Pt(0)
        r = p.add_run(h)
        set_font(r, font_size, True, WHITE)
    set_repeat_table_header(table.rows[0])
    for i, row in enumerate(rows):
        cells = table.add_row().cells
        for j, val in enumerate(row):
            c = cells[j]
            c.width = Inches(widths[j])
            c.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.TOP
            cell_margins(c)
            shade(c, PALE2 if i % 2 == 0 else WHITE)
            p = c.paragraphs[0]
            p.paragraph_format.space_after = Pt(0)
            p.paragraph_format.line_spacing = 1.04
            r = p.add_run(val)
            set_font(r, font_size, False, INK)
    spacer = doc.add_paragraph()
    spacer.paragraph_format.space_after = Pt(1)
    spacer.paragraph_format.space_before = Pt(1)
    return table

def para(text='', style=None, bold_lead=None, color=None, size=None, italic=False):
    p = doc.add_paragraph(style=style)
    if bold_lead and text.startswith(bold_lead):
        r = p.add_run(bold_lead)
        set_font(r, size, True, color or INK)
        r2 = p.add_run(text[len(bold_lead):])
        set_font(r2, size, None, color or INK)
    else:
        r = p.add_run(text)
        set_font(r, size, None, color or INK)
    if italic:
        for run in p.runs:
            run.italic = True
    return p

def bullet(label, text):
    p = doc.add_paragraph(style='List Bullet')
    r = p.add_run(label + ' ')
    set_font(r, 10.5, True, BLUE)
    r = p.add_run(text)
    set_font(r, 10.5, False, INK)
    return p

def numbered(text):
    p = doc.add_paragraph(style='List Number')
    r = p.add_run(text)
    set_font(r, 10.5, False, INK)
    return p

def source(text):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(5)
    r = p.add_run('근거 위치: ' + text)
    set_font(r, 8.5, False, GRAY)
    return p

# Header and footer
header = sec.header.paragraphs[0]
header.alignment = WD_ALIGN_PARAGRAPH.RIGHT
rh = header.add_run('부활 0.5 개발 검토')
set_font(rh, 8.5, False, GRAY)
footer = sec.footer.paragraphs[0]
footer.alignment = WD_ALIGN_PARAGRAPH.CENTER
rf = footer.add_run('정적 코드·문서 검토   |   ')
set_font(rf, 8, False, GRAY)
field = OxmlElement('w:fldSimple')
field.set(qn('w:instr'), 'PAGE')
footer._p.append(field)

# Title and executive summary
p = doc.add_paragraph(style='Title')
r = p.add_run('부활 0.5 개발 검토 보고서')
set_font(r, 25, True, NAVY)
p = doc.add_paragraph(style='Subtitle')
r = p.add_run('0.4.2 구현 코드와 기존 기획서 대조   ·   2026년 12월 1일')
set_font(r, 11, False, GRAY)

p = doc.add_paragraph()
p.paragraph_format.space_after = Pt(8)
r = p.add_run('검토 결론  ')
set_font(r, 12, True, BLUE)
r = p.add_run('현재 게임에는 다섯 옛것의 고유 규칙, 사건, 조사자·사도, 별의 때, 엔딩까지 핵심 플레이가 구현돼 있습니다. 0.5 기획서의 열 가지 개선은 대부분 아직 반영되지 않았으며, 기획서가 먼저 요구하는 0.4.3 주사위 결과 노출 점검도 선행 과제로 남아 있습니다.')
set_font(r, 11, False, INK)

p = doc.add_paragraph()
p.paragraph_format.space_after = Pt(10)
r = p.add_run('검토 범위  ')
set_font(r, 9.5, True, GRAY)
r = p.add_run('게임 HTML과 프로젝트 문서 9개를 정적으로 열람했습니다. 파일 수정, 자동 테스트, 실제 휴대전화 실행은 하지 않았습니다. 따라서 오류 항목은 확인된 동작과 추가 확인이 필요한 위험을 구분해 적었습니다.')
set_font(r, 9.5, False, GRAY)

doc.add_heading('요약', level=1)
bullet('현재 상태:', '단일 HTML 기반의 플레이 가능한 프로토타입입니다. 코드·콘텐츠가 한 파일에 밀집돼 있어 빠르게 배포할 수 있지만, 0.5 기능 추가와 유지보수에는 구조 정리가 필요합니다.')
bullet('핵심 출시 위험:', '모바일 주사위 표시 시점, 기존 저장 데이터 호환성, 지도 교체 후 이동·밸런스 검증, 폰트와 리소스의 상업 이용 권리 확인입니다.')
bullet('권장 순서:', '0.4.3 선행 점검과 세이브 마이그레이션 설계를 먼저 하고, 지도·해금·난이도 등 핵심 구조 변경을 진행한 뒤 모바일 전수 점검을 합니다.')

doc.add_heading('1. 현재 게임의 전체 구조', level=1)
para('게임은 rise.html 한 파일에 화면 마크업, CSS, 내장 폰트, 게임 데이터, 규칙 엔진, 주사위 애니메이션과 지도 렌더링이 함께 들어 있습니다. 별도 빌드 단계 없이 정적 HTML로 실행하는 구성입니다.')
para('플레이 흐름은 첫 화면에서 옛것을 고르고 시작 위치를 정한 뒤, 지도에서 시간을 진행하고 행동하는 방식입니다. 사건·조사자·사도·별의 때에 대응해 부활을 이루거나 봉인당하고, 결과는 책장에 기록됩니다. 조사자, 진화, 설정, 스크랩북 등은 별도 페이지 대신 모달로 표시됩니다.')
para('지도에는 도시 24곳과 특별한 장소 6곳이 있습니다. 현재 지형은 직접 정의한 점과 좌표로 그리며, 도시·길·옛것별 효과가 코드에 포함돼 있습니다. 게임 상태는 브라우저 저장소에 저장됩니다.')
source('rise.html 268-285행(화면 뼈대), 296-368행(장소와 지도), 1477-2108행(규칙과 상태), 2380-2407행(저장)')

doc.add_heading('2. 실제 구현된 게임 시스템', level=1)
add_table(
    ['시스템', '구현 내용'],
    [
        ('전파와 부활', '도시별 물듦, 광기, 문, 경계 등을 날짜별로 갱신합니다. 옛것마다 전파 방식과 부활 조건이 다릅니다.'),
        ('다섯 옛것', '바다, 떨어진 것, 땅 밑의 것, 이름 없는 왕, 문 너머의 것별 시작 위치, 약점, 지도 효과, 봉인 과제가 있습니다.'),
        ('조사자와 사도', '역할·성향을 가진 조사자가 이동하고 수사·봉인·정화를 수행합니다. 사도는 이동, 의식, 설교, 숨기기 등으로 대응합니다.'),
        ('사건과 판정', '선택형 사건, 연속 사건, 조사자 사연, 별의 때·신화 카드와 주사위 판정이 있습니다.'),
        ('성장과 엔딩', '진화 능력, 옛것별 행동과 부활 단계가 있습니다. 엔딩은 옛것별 결과와 잊힘을 포함해 16종입니다.'),
        ('화면과 저장', '지도 터치·확대·이동, 주사위 애니메이션, 소리 켜기·끄기, 글자 크기, 움직임 줄이기, 자동 저장이 구현돼 있습니다.'),
    ],
    [1.45, 5.20],
    font_size=9.4
)
source('rise.html 374-445행(옛것 데이터), 700-1476행(사건 데이터), 1477-2108행(규칙), rise_text_all.md(전체 사건·문구)')

doc.add_heading('3. 아직 구현되지 않은 기능', level=1)
para('rise_spec5.md의 열 가지 요구사항을 현재 코드와 대조했습니다.')
add_table(
    ['0.5 요구사항', '현재 상태'],
    [
        ('빈 그림 칸 제거', '모든 카드에 빈 그림 영역이 항상 표시됩니다.'),
        ('실제 남한 지도', '저해상도 수작업 지형과 별도 좌표를 사용합니다. Natural Earth 지도 데이터와 출처 표시는 없습니다.'),
        ('소리 개선', '켜기·끄기만 있습니다. 음량 조절, 옛것별 배경음, 숨김 탭 정지·복귀가 완성되지 않았습니다.'),
        ('폰 진동', '진동 기능과 설정이 없습니다.'),
        ('옛것 순차 해금', '첫 화면에서 다섯 옛것을 모두 고를 수 있습니다. 해금 상태나 모두 열기 설정은 없습니다.'),
        ('시간 배속 개선', '멈춤·1배·2배·3배 순환입니다. 다음 사건까지, 3배속, 조용한 기간 뒤 자동 배속이 없습니다.'),
        ('처음 3분 안내', '상황별 안내 문구는 있지만 여섯 단계 온보딩, 자동 정지·복원, 첫 60일 조사자 유예는 없습니다.'),
        ('난이도 세 단계', '난이도 선택과 단계별 수치 조정이 없습니다.'),
        ('엔딩 공유 이미지', '엔딩 이미지 생성, 공유, 다운로드 기능이 없습니다.'),
        ('신문 줄 전체 표시', '현재 한 줄에 맞춰 말줄임표로 자릅니다. 자동 스크롤 표시가 없습니다.'),
    ],
    [1.75, 4.90],
    font_size=9.0
)
para('선행 조건: 0.5 기획서는 0.4.3에서 “굴리기 전 결과 노출”을 먼저 점검하라고 명시합니다. 코드에서는 주사위 애니메이션이 끝난 뒤 결과 문구를 보여주도록 구성돼 있으나, 실제 휴대전화에서 문제가 재현되는지는 별도 실행이 필요합니다.')
source('rise_spec5.md 1-60행, rise.html 2490행(신문 자르기), 2574-2580행(카드), 2655-2690행(설정·속도)')

doc.add_heading('4. 기존 기획서와 실제 코드의 차이', level=1)
bullet('기획 방향의 변화는 반영:', '초기 세계 지도 구상에서 한국 배경으로 바뀐 뒤 현재 코드에 30개 장소와 옛것별 지도 규칙이 들어갔습니다.')
bullet('화면 범위는 기획보다 작음:', '디자인 브리프는 16개 화면과 시각 자료를 계획하지만 실제 구현은 지도 화면과 모달 중심입니다. 카드 그림 칸은 비어 있습니다.')
bullet('0.5 문서와 코드의 간격:', '지도 교체, 해금, 난이도, 온보딩, 엔딩 이미지 등은 기획에만 있고 코드에는 없습니다.')
bullet('글쓰기 원칙 검수 필요:', 'flesh_text.md의 쉬운 표현과 선택 결과 구체화 원칙이 사건 전체와 화면 문구에 일관되게 적용됐는지 상업판 편집에서 확인해야 합니다.')
bullet('폰트와 권리 확인:', '디자인 문서의 폰트 지정과 HTML의 Nest Sans 선언이 일치하지 않습니다. 내장 폰트의 사용 권리와 고지 자료는 프로젝트에서 확인하지 못했습니다.')
bullet('판매·배포 구조:', '프로젝트에서 스토어 패키징, 결제, 계정 간 저장 동기화 흐름은 확인되지 않았습니다. 상업 판매 범위에 배포 방식과 저장 정책을 포함할지 정해야 합니다.')
source('old_plan.md, rise_spec.md, rise_spec2.md, rise_spec3.md, rise_spec5.md, rise_design_brief.md, flesh_text.md, rise.html 4-5행 및 2697-2700행')

doc.add_heading('5. UI/UX 문제점', level=1)
bullet('초기 학습 부담:', '지도·상태·뉴스·행동 버튼이 한 화면에 모여 있어 처음 플레이할 때 우선순위를 파악하기 어렵습니다. 상황별 팁은 단계형 온보딩을 대신하기 어렵습니다.')
bullet('지도 접근성:', '지도는 캔버스 하나로 읽히며 화면 읽기 도구에서 세계 지도로 표시됩니다. 개별 도시를 키보드로 선택하는 흐름은 확인되지 않았습니다.')
bullet('완성도 인상:', '카드마다 빈 그림 칸이 있어 미완성으로 보입니다. 제목·선택지·판정 결과의 시각적 우선순위를 다시 잡을 필요가 있습니다.')
bullet('정보 잘림:', '신문 문구가 말줄임표로 끊기며 전체 문구는 스크랩북에 있습니다. 전체 문구를 읽을 수 있다는 점이 화면에서 더 명확해야 합니다.')
bullet('가독성 확인:', '글자 크기 옵션은 있으나 작은 화면에서의 실제 가독성, 색상 대비, 상태 구분은 기기별 점검이 필요합니다.')
source('rise.html 271행(캔버스 접근성 이름), 2490-2498행(신문), 2574행(카드), rise_design_brief.md(접근성 기준)')

doc.add_heading('6. 모바일 호환성 문제', level=1)
para('기반 기능으로는 세로 화면 우선 배치, 안전 영역 여백, 회전 대응, 캔버스 해상도 조정, 지도 확대·이동과 모달 스크롤이 있습니다.')
bullet('브라우저 확대 제한:', 'viewport의 maximum-scale=1, user-scalable=no 설정이 확대를 막습니다. 글자 크기 선택만으로 작은 글씨 문제를 보완하기 어려운 사용자에게 불편할 수 있습니다.')
bullet('작은 화면 터치:', '가까이 놓인 도시의 선택 정확도, 겹침 처리, 352×580과 360×650 화면에서 모달·버튼·글자 잘림을 확인해야 합니다.')
bullet('인앱 브라우저:', 'iOS Safari와 카카오톡 인앱 브라우저에서 Web Audio 첫 재생, 탭 전환 후 소리·게임 복귀 상태를 점검해야 합니다.')
bullet('기기 검증 미실시:', '이번 검토에서는 실제 iPhone·Android 기기에서 실행하지 않았으므로 호환성 여부를 확정할 수 없습니다.')
source('rise.html 1행(viewport), 2353-2359행(주사위 탭 전환), 2722-2723행(저장·정지), rise_design_brief.md(기준 화면)')

doc.add_heading('7. 게임 진행 중 발생할 수 있는 오류', level=1)
para('아래 항목은 코드 구조에서 확인한 위험입니다. 재현 여부는 테스트하지 않았습니다.')
add_table(
    ['위험', '가능한 영향과 확인할 내용'],
    [
        ('주사위 결과 시점', '결과를 먼저 계산한 뒤 애니메이션을 재생합니다. 프레임 저하, 탭 전환, 움직임 줄이기 모드에서도 결과가 먼저 보이지 않는지 실기기에서 확인해야 합니다.'),
        ('세이브 버전', '불러오기가 상태 v3만 받아들이며 다른 버전 변환 경로가 없습니다. 0.5의 해금·난이도 값을 추가할 때 기존 0.4.2 기록을 보존해야 합니다.'),
        ('임시 카드 상태', '게임 상태는 저장하지만 열린 카드와 화면 큐는 저장하지 않습니다. 카드가 열린 채 탭을 닫거나 복귀할 때 반복·누락 여부를 확인해야 합니다.'),
        ('저장소 실패', '저장소 접근 예외를 조용히 처리합니다. 저장 공간 부족이나 브라우저 제한에서 저장 실패를 알리고 복구하는 흐름은 확인되지 않았습니다.'),
        ('지도 경로', '장소와 길이 수작업 데이터입니다. 연결이 올바른 장소를 가리키는지, 이동과 육지·바다 표현이 일치하는지 데이터 검증이 필요합니다.'),
    ],
    [1.35, 5.30],
    font_size=9.0
)
source('rise.html 2092-2094행(세이브 검증), 2350-2365행(주사위), 2380-2407행(저장), 334-368행(길과 지도 데이터)')

doc.add_heading('8. 디자인 개선이 필요한 화면', level=1)
bullet('첫 화면과 옛것 선택:', '0.5 해금과 난이도 선택을 포함하고, 옛것별 규칙 차이를 짧게 비교할 수 있어야 합니다.')
bullet('메인 지도:', '지형 정확도, 도시 표식, 선택 피드백과 상태 가독성을 함께 개선해야 합니다. 지도 데이터 교체는 길과 밸런스에도 영향을 줍니다.')
bullet('사건·주사위 카드:', '빈 그림 영역 제거, 선택지의 위험·결과 표시, 판정 결과 공개 순서를 정돈해야 합니다.')
bullet('진화·조사자·사도 화면:', '행동, 비용, 대상, 결과를 빠르게 비교할 수 있도록 정보 구조를 재검토해야 합니다.')
bullet('엔딩과 책장:', '공유 이미지에 들어갈 엔딩 문구, 지도 배경, 날짜·난이도·칭호와 공유 동작을 한 경험으로 설계해야 합니다.')
bullet('설정:', '음량, 진동, 난이도, 속도 설정이 추가되므로 설정을 찾기 쉽고 선택 결과를 바로 확인할 수 있어야 합니다.')

doc.add_heading('9. 기존 코드를 재사용할 수 있는 범위', level=1)
para('재사용 가치가 높은 부분은 게임 규칙 엔진, 다섯 옛것의 고유 규칙, 조사자·사도·사건 데이터, 카드 판정 흐름, 16개 엔딩과 책장, 주사위 렌더링, 반응형 화면의 기본 골격입니다.')
para('지도 렌더링과 입력 처리 방식은 참고할 수 있지만, 실제 지형을 적용하면 도시 좌표, 육로·바닷길, 제주·울릉도 배치, 이동 균형을 함께 조정해야 합니다. 사건 문구와 화면 디자인도 초안으로 재사용하되 상업판 가독성·내용·권리는 별도로 검수해야 합니다.')
source('rise.html 1477-2108행(규칙), 2574-2580행(카드), 2657-2659행(책장), 2893-3090행(지도·소리)')

doc.add_heading('10. 0.5 개발을 위한 권장 작업 순서', level=1)
for item in [
    '0.4.2 기준선을 확정하고, 알려진 문제와 현재 세이브 형식을 기록합니다. 0.4.3 선행 조건인 모바일 주사위 결과 노출을 확인합니다.',
    '내장 폰트와 사용 리소스의 상업 이용 권리·고지 방식을 확인하고, 판매 배포 경로와 저장 정책을 정합니다.',
    '기존 진행 기록을 유지하도록 세이브 마이그레이션을 설계합니다. 해금과 난이도 구현보다 먼저 처리합니다.',
    '카드의 빈 그림 칸을 없애고, 실제 지도 데이터·도시 위치·경로를 교체한 뒤 이동과 전파 밸런스를 조정합니다.',
    '옛것 순차 해금과 난이도 세 단계를 적용하고 책장·엔딩 기록에 반영합니다.',
    '단계형 첫 3분 안내와 조사자 유예를 구현하고, 기존 상황별 팁과 겹치지 않도록 정리합니다.',
    '다음 사건까지 배속, 3배속, 조용한 기간 자동 배속을 추가합니다.',
    '옛것별 배경음, 음량, 탭 숨김 정지·복귀, 진동 설정과 미지원 기기 처리를 구현합니다.',
    '신문 줄 표시 규칙과 움직임 줄이기 처리를 맞추고, 엔딩 이미지 공유·다운로드를 추가합니다.',
    '작은 화면부터 실제 iPhone·Android·카카오톡 인앱 브라우저까지 시작-엔딩-저장 복귀를 점검하고, 사용성 피드백과 상업판 출시 확인을 마칩니다.',
]:
    numbered(item)

doc.add_heading('참고한 프로젝트 문서와 코드 위치', level=1)
para('게임 코드: rise.html. 주요 구간은 지도·장소 296-368행, 옛것 374-445행, 사건 700-1476행, 규칙과 저장 1477-2108행, 카드·설정·속도 2490-2690행, 지도·소리 2893-3090행입니다.')
para('기획·콘텐츠 문서: 읽어주세요.md, old_plan.md, rise_design_brief.md, rise_spec.md, rise_spec2.md, rise_spec3.md, rise_spec5.md, flesh_text.md, rise_text_all.md.')
para('이 보고서는 정적 문서·코드 검토 결과입니다. 테스트나 실제 기기 확인으로 입증된 결과와 구분해 읽어 주세요.', color=GRAY, size=9.5)

# Normalize table paragraph fonts and avoid table rows being split where possible.
for table in doc.tables:
    for row in table.rows:
        trPr = row._tr.get_or_add_trPr()
        cant = OxmlElement('w:cantSplit')
        trPr.append(cant)

doc.core_properties.title = '부활 0.5 개발 검토 보고서'
doc.core_properties.subject = '0.4.2 코드와 기존 기획서 대조'
doc.core_properties.author = 'OpenAI'
doc.core_properties.keywords = '부활, 0.5, 게임 기획, 코드 검토'
doc.save(OUT)
print(OUT)
print(os.path.getsize(OUT))

