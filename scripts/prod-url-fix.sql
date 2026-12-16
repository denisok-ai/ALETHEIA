UPDATE SystemSetting SET value='https://avaterra-school.ru' WHERE key IN ('site_url','nextauth_url') AND value LIKE '%localhost%';
UPDATE SystemSetting SET value='https://avaterra-school.ru' WHERE key='nextauth_url' AND trim(value)='';
