from playwright.sync_api import sync_playwright
from pathlib import Path
from datetime import date,datetime,timezone
from urllib.parse import urlparse
import re
base='https://ledger.test'
day=date.today().isoformat()
stamp=datetime.now(timezone.utc).isoformat()
def txn(i,desc,c,a):
 return dict(id=str(i),date=day,description=desc,account="Checking",category=c,amount=a,source="sf",sourceId='sf:'+str(i),accountUrn="demo",srcAccount="Checking")
ledger=[txn(i,*row) for i,row in enumerate([('Payroll','Salary',4150),('Corner Store','Groceries',-82.65),('Market refund','Groceries',7.45),('Transfer to savings','Transfer',-450),('Fuel Stop','Fuel',-56),('Green Coffee','Restaurants',-16.3),('Hotel','Travel',-1500)])]
queue=[txn(11,'Books','Shopping',-15),txn(12,'Movie','Entertainment',-37)]
balances=[dict(name='Checking',accountUrn='demo',balance=3450.01),dict(name='Venmo',accountUrn='plaid:a',balance=41.27,source='plaid'),dict(name='Sample Card',accountUrn='cc',balance=-450.33)]
responses={'transactions':dict(transactions=ledger,savedAt=stamp,exists=True),'config':dict(config=dict(accounts=['Checking','Venmo','Sample Card'],expenseCategories=['Groceries','Fuel','Entertainment','Restaurants','Shopping','Travel','Other'],incomeCategories=['Salary'],accountTypeOverrides={'cc':'credit','demo':'checking'},simplefinAcknowledgedAccounts=['cc','demo'])),'account-map':dict(map={'demo':'Checking','cc':'Sample Card'}),'budgets':dict(budgets={'Groceries':380}),'simplefin-sync':dict(transactions=queue,accountBalances=balances,accountCount=3),'simplefin-sync?pending=1':dict(transactions=queue,lastFetchAt=stamp),'apple-daily-cash-rule':dict(savedAt=stamp),'category-description-rules':dict(rules=[],savedAt=stamp)}
import json,sys,shutil
build=Path(sys.argv[1] if len(sys.argv)>1 else 'dist').resolve()
responses['simplefin-sync?balances=1']=dict(accountBalances=balances)
responses['snapshots']={'retentionDays':7,'snapshots':[day]}
responses['snapshots?household=1']={'format':'household-v2','settings':{},'transactions':ledger,'versions':[stamp]}
writes=[]
errors=[]

def handler(route):
    req=route.request
    if not req.url.startswith(base+'/'): return route.abort()
    name=req.url[len(base)+1:]
    if name.startswith('api/'):
        if req.method!='GET':
            writes.append((req.method,name,req.post_data_json if req.post_data else None))
            if name=='api/budgets' and len([w for w in writes if w[1]==name])==1:
                return route.fulfill(status=503,json={'error':'Test'})
            return route.fulfill(json={'ok':True,'savedAt':datetime.now(timezone.utc).isoformat()})
        return route.fulfill(json=responses.get(name[4:],{}))
    return route.fulfill(path=build/(name or 'index.html'))

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=shutil.which('chromium'))
    for w,h in [(390,844),(1366,820),(320,640)]:
        ctx=browser.new_context(viewport={'width':w,'height':h},service_workers='block')
        ctx.route("**/*",handler)
        ctx.add_init_script("""if (!localStorage.getItem('booted')) {
          localStorage.setItem('household_session','cookie');
          localStorage.setItem('booted','1');
          localStorage.setItem('household_last_active',String(Date.now()))
        }""")
        p=ctx.new_page()
        p.set_default_timeout(5000)
        p.on('pageerror',lambda e: errors.append(str(e)))
        p.goto(base)
        def click(text):p.get_by_text(text,exact=True).first.click()
        def nav(text):p.locator('nav').get_by_title(text,exact=True).click()
        def check(name):
            p.wait_for_timeout(300)
            if len(sys.argv)>2:p.screenshot(path=str(Path(sys.argv[2])/f'{w}-{name}.png'))
            assert not p.locator('body').get_by_text('Something went wrong',exact=False).count()
            assert p.evaluate('[...document.querySelectorAll("main:not([hidden]),nav,header")].every(e=>e.scrollWidth<=e.clientWidth+1)'),(w,name)
        p.locator('summary').filter(has_text='Month review').first.wait_for()
        check('Home')
        p.locator('summary').filter(has_text='Month review').first.click()
        check('month')
        p.get_by_role('button',name='Travel ›',exact=True).first.click()
        p.get_by_text('Hotel',exact=True).first.wait_for()
        assert not p.get_by_text('Payroll',exact=True).first.is_visible()
        p.get_by_role('button',name=re.compile('Back ·')).click()
        nav('Trends')
        check('Trends')
        nav('Txns')
        check('Txns')
        nav('Import')
        click('Pending')
        p.locator('input[type=checkbox]').first.click()
        p.locator('select').last.select_option(label='Fuel')
        nav('Txns')
        nav('Import')
        check('Import')
        assert p.locator('input:checked').count()==1
        assert p.locator('select').last.input_value()=='Fuel'
        if w==390:
            click('Import 1 transaction')
            p.wait_for_timeout(1400)
            assert not any(m=='DELETE' for m,_,_ in writes)
            saved=[data for _,path,data in writes if path=='api/transactions']
            assert saved and len(saved[-1]['transactions'])==len(ledger)+1
            assert saved[-1]['transactions'][0]['category']=='Fuel'
            responses['snapshots?household=1']['transactions']=saved[-1]['transactions']
            p.get_by_title('Hide values',exact=True).click()
            nav('Settings')
            click('Monthly budgets')
            assert p.locator('input[type=number]').count()==0
            click('Reveal budgets for this edit')
            field=p.locator('input[type=number]').first
            field.fill('501')
            click('Save budgets')
            p.get_by_text('Not saved · Retry',exact=True).wait_for()
            assert field.input_value()=='501'
            click('Not saved · Retry')
            p.get_by_text('Reveal budgets for this edit').wait_for()
            nav('Home')
            nav('Settings')
            click('Daily snapshots')
            p.get_by_text('Up to 7 days.',exact=False).wait_for()
            nav('Home')
            nav('Settings')
            click('Backup & restore')
            p.locator('input[type=password]').fill('demo fixture passphrase')
            with p.expect_download() as download:
                click('Download encrypted safety copy')
                p.wait_for_timeout(1000)
                print(p.locator("body").inner_text()[-580:])
            path=download.value.path()
            p.locator('input[type=file]').first.set_input_files(path)
            p.get_by_text('Safety copy verified.',exact=True).wait_for()
            p.locator('input[type=file]').first.set_input_files(path)
            p.get_by_text('Merge 0 entries',exact=True).wait_for()
        nav('Home')
        nav('Settings')
        check('Settings')
        if w==390:
            other=ctx.new_page()
            other.goto(base)
            other.get_by_title('Txns').click()
            other.get_by_text('Payroll',exact=True).wait_for()
            click('Sign out')
            other.get_by_text('Sign in with your Google account to continue',exact=False).wait_for(timeout=5000)
            assert not p.evaluate('sessionStorage.getItem("sf_balances_cache_v1")')
            assert any('logout=1' in path for _,path,_ in writes)
        ctx.close()
        print('Verified',w,h)
    browser.close()
assert not errors,errors
