import sys
if __name__=='__main__':
    import os
    if os.path.basename(sys.executable).lower()=='mcstructurebackend.exe' and '--backend' not in sys.argv:
        try:
            import ctypes
            ctypes.windll.user32.MessageBoxW(0,'这是 MC Structure Studio 的转换后端，不能直接启动。\n请运行桌面主程序 MCStructureStudio.exe。','MC Structure Studio',0x30)
        except Exception: pass
        raise SystemExit(0)
    if '--backend' in sys.argv:
        from app.shell import backend_main
        backend_main()
    else:
        from app.shell import main
        main()
