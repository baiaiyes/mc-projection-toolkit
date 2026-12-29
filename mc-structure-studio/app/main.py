import os, sys
from .api import Api
def resource(*parts):
    base=getattr(sys,'_MEIPASS',os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    return os.path.join(base,'app','web',*parts)
def main():
    import webview
    api=Api(); window=webview.create_window('MC Structure Studio',resource('index.html'),js_api=api,width=1440,height=900,min_size=(1180,700),background_color='#0b1117',text_select=True)
    api._window=window; webview.start(gui='edgechromium',debug=False)
if __name__=='__main__': main()
