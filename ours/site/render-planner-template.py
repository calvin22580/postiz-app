# OURS (2026-12-27): makes the free planner on /guides/social-media-planner-template/:
# an .xlsx with four sheets, and the Plan sheet as a .csv. Run it by hand when the
# dates in pages/basics.mjs or the words below change. Never run by the site build.
#
#   python3 ours/site/render-planner-template.py      needs openpyxl and node
#
# The dates come from pages/basics.mjs, so they match the UK calendar. No macros,
# and plain Arial, so it opens the same in Excel, Google Sheets and Numbers.
import csv
import io
import re
import subprocess
import zipfile
from datetime import date, datetime, timedelta
from pathlib import Path

from openpyxl import Workbook
from openpyxl.formatting.rule import FormulaRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.worksheet.pagebreak import Break

SITE = Path(__file__).resolve().parent
OUT = SITE / 'public/guides/social-media-planner-template'
NAME = 'uk-social-media-planner-2027'
YEAR = 2027
STATUSES = ['Idea', 'Written', 'Scheduled', 'Posted']

INK, VIOLET, LILAC, BUTTER, RULE = '121212', '4F23D9', 'F1EDFF', 'FFF3B8', 'D9D5E3'
line = Side(style='thin', color=RULE)
box = Border(left=line, right=line, top=line, bottom=line)
fill = lambda colour: PatternFill('solid', start_color=colour, end_color=colour)
font = lambda **options: Font(name='Arial', **{'size': 10, 'color': INK, **options})

# Kind, the post, the picture. Brackets are for facts only the owner knows.
IDEAS = [
    ('Hours and news', 'We’re open [days and times] this week. [Anything different, such as a late night or an early close.]', 'Your shopfront or front door'),
    ('Hours and news', 'We’re closed on [date] for [reason]. We’re back on [date]. If it’s urgent, [who to call].', 'A plain sign with the date in large letters'),
    ('Hours and news', 'New from [date]: [service, product or opening time]. [Who it’s for, in one line.]', 'The new thing on its own'),
    ('Hours and news', 'Coming to see us? [Where to park, the nearest stop or which door to use.]', 'The view from the street'),
    ('Your work', 'Finished this week in [town]: [the job]. It took [time] and the tricky part was [detail].', 'Before and after, with the customer’s permission'),
    ('Your work', 'Just in: [product]. [One true thing about it.] It’s [price] and we have [number].', 'The product in daylight'),
    ('Your work', 'How we [make or do something], in [number] steps: [step], [step], [step].', 'One photo for each step'),
    ('Your work', 'What’s included when you book [service]: [list]. What isn’t: [list].', 'You at work'),
    ('Your work', '[Product] or [product]? Here’s how we’d choose: [reason for each].', 'The two side by side'),
    ('Questions people ask', 'We’re often asked [question]. The short answer: [answer].', 'Whoever answers it most'),
    ('Questions people ask', 'How much does [service] cost? From [price, with VAT if you charge it]. What changes the price: [two things].', 'A finished example'),
    ('Questions people ask', 'How long does [job] take? Usually [time]. Allow longer if [reason].', 'A job halfway through'),
    ('Questions people ask', 'Before you book [service], have these ready: [list].', 'The things on a table'),
    ('Questions people ask', 'One thing to check before you buy [product], here or anywhere else: [tip].', 'A close-up of what to look for'),
    ('People', 'Meet [name], who [what they do]. Ask them about [subject].', 'Them at work, once they’ve agreed'),
    ('People', '[Name] has been with us for [time]. [Something they’re good at.]', 'Them now, or an old photo they’re happy with'),
    ('People', 'We buy our [item] from [supplier] in [place], because [reason].', 'The delivery, or a visit to the supplier'),
    ('People', 'Need [something you don’t do]? We send people to [local business].', 'Their shopfront, once you’ve asked'),
    ('Bookings and offers', 'We have [number] spaces left on [day]. To book, [how].', 'The chair, table or diary, ready to go'),
    ('Bookings and offers', '[Offer], from [date] to [date]. [Any condition people should know before they come.]', 'What they get'),
    ('Bookings and offers', 'Order by [date] to have it by [date]. After that, [what’s still possible].', 'An order being packed'),
    ('Bookings and offers', 'Booking for [month] is open. We’re already full on [dates].', 'The same time last year'),
    ('Dates and seasons', '[Bank holiday]: we’re open [times]. Back to normal on [date].', 'A plain sign with the times'),
    ('Dates and seasons', '[Event] is on [date]. We’re [what you’re doing]. Tell us by [date] if you’d like to join in.', 'Last year’s, or you setting up'),
    ('Dates and seasons', 'It’s nearly [season]. Now’s a good time to [job], because [reason].', 'What it looks like if it’s left'),
    ('Dates and seasons', '[Number] years ago today we [opened, moved or started]. Thank you to [who helped].', 'An old photo'),
    ('Behind the scenes', 'What [time] looks like here: [what you’re doing before you open].', 'The room before anyone arrives'),
    ('Behind the scenes', 'Something we changed this month: [change]. Why: [reason].', 'The old way and the new way'),
    ('Behind the scenes', 'The tool we’d miss most: [tool]. We use it for [job].', 'The tool, worn edges and all'),
    ('A question for them', 'We’re choosing between [option] and [option] for [use]. Which would you go for?', 'Both options in one photo'),
]

HOW_TO = [
    ('Start here', [
        'Save your own copy first. In Google Sheets, start a blank sheet, choose File, Import, Upload and pick this file. Excel and Numbers can open it as it is.',
        'Look at the Dates 2027 sheet and choose the ones your customers care about. Add your own holidays and busy weeks.',
        'Fill in the Plan sheet a month at a time. There’s a row for every Monday, Wednesday and Friday.',
    ]),
    ('Change the days', [
        'Type over a date to move a post. The day beside it changes by itself.',
        'Posting less often? Delete the rows you don’t need. Posting more, or to a second account? Copy a row, insert it below and change the date.',
    ]),
    ('What the Status means', [
        'Idea: a few words so you don’t forget it.',
        'Written: the words and picture are ready.',
        'Scheduled: it’s waiting in the app or tool that will post it.',
        'Posted: it’s out, and you’ve looked at it.',
    ]),
    ('The Ideas sheet', [
        'Brackets are for facts only you know. Swap every one for something true, or leave that part out.',
        'Ask before you show a customer, their home or a member of your team.',
    ]),
    ('Dates marked “expected”', [
        'Some festivals depend on the moon and can move by a day or two. Check nearer the time.',
    ]),
    ('Printing', [
        'It prints on A4, landscape. Each month starts on a new page, and longer posts can take it to two.',
    ]),
]


def header(sheet, titles, widths):
    for column, (title, width) in enumerate(zip(titles, widths), 1):
        cell = sheet.cell(1, column, title)
        cell.font = font(bold=True, color='FFFFFF')
        cell.fill = fill(INK)
        cell.border = box
        cell.alignment = Alignment(horizontal='left', vertical='center', indent=1, wrap_text=True)
        sheet.column_dimensions[cell.column_letter].width = width
    sheet.row_dimensions[1].height = 24
    sheet.freeze_panes = 'A2'


def paper(sheet, fit=True):
    sheet.page_setup.orientation = 'landscape'
    sheet.page_setup.paperSize = sheet.PAPERSIZE_A4
    margins = sheet.page_margins
    margins.left = margins.right = 0.4
    margins.top, margins.bottom, margins.header, margins.footer = 0.5, 0.6, 0.3, 0.3
    sheet.print_options.horizontalCentered = True
    sheet.oddFooter.left.text = '&A'
    sheet.oddFooter.right.text = 'Page &P of &N'
    if fit:
        sheet.sheet_properties.pageSetUpPr.fitToPage = True
        sheet.page_setup.fitToHeight = 0


def row_of(sheet, row, values, height, shade=None):
    for column, value in enumerate(values, 1):
        cell = sheet.cell(row, column, value or None)
        cell.font = font()
        cell.border = box
        cell.alignment = Alignment(horizontal='left', vertical='center', indent=1, wrap_text=True)
        if shade:
            cell.fill = fill(shade)
    sheet.row_dimensions[row].height = height


def lines(text, width):
    return -(-len(text or '') // width) or 1


first = date(YEAR, 1, 1)
slots = [day for day in (first + timedelta(n) for n in range(366)) if day.year == YEAR and day.weekday() in (0, 2, 4)]
# Kanosena's own reader (many.posts.read.ts) needs Post. It takes a column called Day for a date.
PLAN = ['Date', 'Weekday', 'Time', 'Account', 'Post', 'Picture', 'Link', 'Status']

book = Workbook()
plan = book.active
plan.title = 'Plan'
header(plan, PLAN, [13, 11, 9, 16, 44, 19, 17, 12])
for row, day in enumerate(slots, 2):
    # Every other month is shaded, so each one is easy to find.
    row_of(plan, row, [day, f'=IF(A{row}="","",A{row})'] + [None] * (len(PLAN) - 2), 32, LILAC if day.month % 2 == 0 else None)
    plan.cell(row, 1).number_format = 'dd/mm/yyyy'
    plan.cell(row, 2).number_format = 'ddd'
    plan.cell(row, 3).number_format = 'hh:mm'
    if row > 2 and day.month != slots[row - 3].month:
        plan.row_breaks.append(Break(id=row - 1))
last = len(slots) + 1
status = DataValidation(type='list', formula1=f'"{",".join(STATUSES)}"', allow_blank=True, showErrorMessage=True)
status.errorTitle, status.error = 'Status', 'Choose one from the list, or leave it empty.'
plan.add_data_validation(status)
status.add(f'H2:H{last}')
for name, colour in zip(STATUSES, ['FFFFFF', BUTTER, 'D6CBFF', 'CDEBD3']):
    plan.conditional_formatting.add(f'H2:H{last}', FormulaRule(formula=[f'$H2="{name}"'], fill=fill(colour)))
plan.auto_filter.ref = f'A1:H{last}'
plan.print_title_rows = '1:1'
paper(plan, fit=False)
plan.page_setup.scale = 94  # fits the width, and unlike "fit to page" it keeps the breaks between months

# The dates, exactly as the UK calendar's own spreadsheet has them.
calendar = subprocess.run(
    ['node', '--input-type=module', '-e', f"import {{ calendarCsv }} from '{(SITE / 'pages/basics.mjs').as_uri()}'; process.stdout.write(calendarCsv());"],
    check=True, capture_output=True, encoding='utf-8').stdout
rows = list(csv.reader(io.StringIO(calendar.lstrip('\ufeff'))))
uk = lambda text: datetime.strptime(text, '%d/%m/%Y').date() if text else None
dates = book.create_sheet('Dates 2027')
header(dates, rows[0][:5], [13, 13, 38, 34, 60])
for row, (day, end, what, where, idea, _) in enumerate(rows[1:], 2):
    row_of(dates, row, [uk(day), uk(end), what, where, idea], 6 + 13 * max(lines(idea, 52), lines(what, 32), lines(where, 28)), BUTTER if where.startswith('Bank holiday') else None)
    for column in (1, 2):
        dates.cell(row, column).number_format = 'dd/mm/yyyy'
    dates.cell(row, 3).font = font(bold=True)
dates.auto_filter.ref = f'A1:E{len(rows)}'
dates.print_title_rows = '1:1'
paper(dates)

ideas = book.create_sheet('Ideas')
header(ideas, ['Kind', 'Swap the brackets for your own facts', 'A picture to go with it'], [22, 84, 42])
for row, (kind, text, picture) in enumerate(IDEAS, 2):
    shade = LILAC if list(dict.fromkeys(k for k, *_ in IDEAS)).index(kind) % 2 else None
    row_of(ideas, row, [kind, text, picture], 6 + 13 * max(lines(text, 78), lines(picture, 38)), shade)
    ideas.cell(row, 1).font = font(bold=True)
ideas.print_title_rows = '1:1'
paper(ideas)

guide = book.create_sheet('How to use it')
guide.sheet_view.showGridLines = False
guide.column_dimensions['A'].width = 110
guide['A1'] = 'How to use this planner'
guide['A1'].font = font(size=18, bold=True)
guide.row_dimensions[1].height = 32
row = 2
for title, points in HOW_TO:
    row += 1
    guide.cell(row, 1, title).font = font(size=12, bold=True, color=VIOLET)
    guide.row_dimensions[row].height = 20
    for point in points:
        row += 1
        cell = guide.cell(row, 1, point)
        cell.font = font(size=11)
        cell.alignment = Alignment(vertical='top', wrap_text=True)
        guide.row_dimensions[row].height = 4 + 15 * lines(point, 100)
row += 2
guide.cell(row, 1, 'Made by Kanosena, kanosena.com').font = font(size=9, color='6B6578')
paper(guide)

book.properties.title = f'UK social media planner {YEAR}'
book.properties.creator = 'Steady Lamp Ltd'
OUT.mkdir(parents=True, exist_ok=True)
made = io.BytesIO()
book.save(made)

# openpyxl leaves a formula's answer out, so a preview on a phone would show an
# empty Weekday column. Put the answers in, and fix the times so the same words
# always make the same file. It also keeps each cell's words in the cell, which
# some apps can't read, so move them to the shared list that Excel uses. And let
# a row grow when somebody types a long post in it.
words = {}
KIND = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings'
TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml'
with zipfile.ZipFile(made) as source, zipfile.ZipFile(OUT / f'{NAME}.xlsx', 'w', zipfile.ZIP_DEFLATED) as target:
    for item in source.namelist():
        data = source.read(item).decode('utf-8')
        if item == 'xl/worksheets/sheet1.xml':
            data = data.replace('ht="32" customHeight="1"', 'ht="32"')
            for number, day in enumerate(slots, 2):
                data, found = re.subn(rf'(<c r="B{number}"[^>]*><f>[^<]*</f>)<v\s*/>|(<c r="B{number}"[^>]*><f>[^<]*</f>)<v></v>',
                                      lambda m, day=day: f'{m[1] or m[2]}<v>{(day - date(1899, 12, 30)).days}</v>', data)
                assert found == 1, f'No Weekday formula in row {number}'
        if item.startswith('xl/worksheets/'):
            data = re.sub(r't="inlineStr"><is><t>([^<]*)</t></is>', lambda m: f't="s"><v>{words.setdefault(m[1], len(words))}</v>', data)
            assert 'inlineStr' not in data, item
        if item == 'xl/_rels/workbook.xml.rels':
            data = data.replace('</Relationships>', f'<Relationship Type="{KIND}" Target="/xl/sharedStrings.xml" Id="rIdWords"/></Relationships>')
        if item == '[Content_Types].xml':
            data = data.replace('</Types>', f'<Override PartName="/xl/sharedStrings.xml" ContentType="{TYPE}"/></Types>')
        if item == 'docProps/core.xml':
            data = re.sub(r'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ', '2026-12-27T00:00:00Z', data)
        target.writestr(zipfile.ZipInfo(item, (2026, 12, 27, 0, 0, 0)), data, zipfile.ZIP_DEFLATED)
    listed = ''.join(f'<si><t>{text}</t></si>' for text in words)
    target.writestr(zipfile.ZipInfo('xl/sharedStrings.xml', (2026, 12, 27, 0, 0, 0)),
                    f'<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" uniqueCount="{len(words)}">{listed}</sst>', zipfile.ZIP_DEFLATED)

# The byte order mark tells Excel it's UTF-8.
with open(OUT / f'{NAME}.csv', 'w', encoding='utf-8-sig', newline='') as file:
    writer = csv.writer(file)
    writer.writerow(PLAN)
    writer.writerows([f'{day:%d/%m/%Y}', f'{day:%a}'] + [''] * (len(PLAN) - 2) for day in slots)
print(f'{len(slots)} slots, {len(rows) - 1} dates, {len(IDEAS)} ideas')
