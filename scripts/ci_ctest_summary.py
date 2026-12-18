"""Expose failing CTest names in Actions annotations, without dumping test output."""
import sys
import xml.etree.ElementTree as ET


def failure_summary(root):
    failed = [case.get('name', '?') for case in root.iter('testcase')
              if case.find('failure') is not None or case.find('error') is not None]
    if not failed:
        return ''
    names = ', '.join(failed[:40]).replace('%', '%25').replace('\r', '%0D').replace('\n', '%0A')
    return f'::error title=CTest::{len(failed)} failed tests. {names}'


if __name__ == '__main__':
    print(failure_summary(ET.parse(sys.argv[1]).getroot()))
